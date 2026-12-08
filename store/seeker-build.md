# Building Bazaar for the Solana dApp Store (Seeker)

Everything from an empty machine to a signed APK running on a Seeker or an emulator. The plan and the reasons are in `docs/SPEC-STORE.md`; this file is the how.

Run every command in your own terminal. Steps marked **you only** ask for a password or an agreement: type those yourself, never into chat, a file in a repo, or Vercel.

## The fixed values

| Item | Value | Can it change |
| --- | --- | --- |
| Application id | `fun.bazaarr` | Never. Must match the Publisher Portal's Package Name exactly |
| App name | Bazaar | Yes |
| Start address | `https://www.bazaarr.fun/?shell=seeker` | With a new build. `www` because `bazaarr.fun` redirects to it, and the shell opens other hosts in the browser |
| Shell manifest | `bazaar/store/seeker-manifest.json` | Yes |
| Shell project | `~/bazaar-shell` (beside the repo, no secrets in it) | Yes |
| Keystore | `~/keys/bazaar-dappstore.keystore`, alias `bazaar` | Never. Every update must be signed with it |
| First version | versionCode 1, versionName 1.0.0 | Rises with every shell update |

The folders, side by side:

```
~/bazaar          the game (this repo)
~/bazaar-shell    the Android project webshell makes
~/keys            the keystore, outside both
```

## 1. Tools

Needed: JDK 17 or newer, the Android SDK, Node.

```bash
java -version                       # 17 or newer
echo $ANDROID_HOME                  # usually ~/Library/Android/sdk
npx solana-mobile@latest doctor     # checks all of it
```

`doctor` should end with "Ready for Solana Mobile development". If it asks for `JAVA_HOME`, add this to `~/.zshrc` and open a new terminal:

```bash
export JAVA_HOME=$(/usr/libexec/java_home -v 17)
```

Android tools used below:

```bash
ADB="$ANDROID_HOME/platform-tools/adb"
SDKM="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
APKSIGNER="$ANDROID_HOME/build-tools/36.0.0/apksigner"
```

## 2. The live site comes first

The app is a window onto `https://www.bazaarr.fun`. It shows whatever is deployed there, so the store work in the game must be live before testing:

- Mobile Wallet Adapter inside the app (`src/instrumentation-client.ts`)
- The Android back button (`src/ui/ShellBack.tsx`)
- The no-connection screen (`src/ui/Offline.tsx`)
- The `surface: "seeker"` analytics tag (`src/lib/surface.ts`)

Check it is live:

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://www.bazaarr.fun/icons/icon-192.png   # 200 when deployed
```

Changes to the web game never need a new APK. Only changes to the shell do (section 9).

## 3. A device to test on

### A real Seeker or Android phone (best)

Only a real phone can test the wallet hand-off, and the Seeker has its wallet built in.

1. On the phone: Settings, About phone, tap Build number seven times to turn on Developer options.
2. Settings, Developer options, turn on USB debugging.
3. Plug it in by USB and accept the "Allow USB debugging" prompt on the phone.
4. Check:

   ```bash
   "$ADB" devices -l     # the phone shows as "device", for example model:Seeker
   ```

   `unauthorized` means the prompt on the phone was not accepted yet.

### An emulator

Takes 5 to 10 GB of disk. It has no wallet app, so it can test Paper play, the back button and the no-connection screen, but not connecting a wallet.

```bash
npx solana-mobile@latest emulator create --start
npx solana-mobile@latest emulator tune solana-mobile    # optional tweaks for testing
```

Other emulator commands: `emulator list`, `emulator start solana-mobile`, `emulator stop solana-mobile`, `emulator status`.

If `create` fails with "contains no system images", an earlier download of the system image stopped halfway. Remove it and download it again (**you only**: `sdkmanager` may ask you to accept Google's licence):

```bash
"$SDKM" --uninstall "system-images;android-36;google_apis_playstore;arm64-v8a"
"$SDKM" --install "system-images;android-36;google_apis_playstore;arm64-v8a"
npx solana-mobile@latest emulator create --start
```

With a phone and an emulator both connected, name the one you mean: `"$ADB" -s <serial> ...`, with the serial from `adb devices`.

## 4. Make the Android project and the signing key (once)

**You only:** the first run creates the keystore and asks for its passwords.

```bash
cd ~
npx solana-mobile@latest webshell init bazaar-shell \
  --manifest bazaar/store/seeker-manifest.json \
  --url "https://www.bazaarr.fun/?shell=seeker" \
  --app-name Bazaar \
  --application-id fun.bazaarr \
  --version-code 1 --version-name 1.0.0 \
  --keystore-path ../keys/bazaar-dappstore.keystore \
  --keystore-alias bazaar
```

`--keystore-path` is relative to `bazaar-shell`, so the key lands in `~/keys`.

Straight away, before anything else:

1. Put both passwords (keystore and key) in your password manager.
2. Copy `~/keys/bazaar-dappstore.keystore` to two offline places, for example two USB drives kept apart.
3. Fill in the record in section 10.

If the key is lost, Bazaar can never be updated in the store under this listing.

To make the project again later (a new icon, a new name), run the same `init` with `--force`. It reuses the existing keystore.

### Two changes to the generated project

**Portrait only.** `webshell init` ignores the manifest's `"orientation": "portrait"`. Lock it in `~/bazaar-shell/app/src/main/AndroidManifest.xml`, on the `.MainActivity` activity:

```xml
android:screenOrientation="portrait"
```

**No pull-to-refresh.** `webshell init` wraps the game in pull-to-refresh, which takes every downward drag on a page that never scrolls, as Bazaar's does, and makes panning and panel scrolling stutter. Turn it off in `~/bazaar-shell/app/src/main/java/_fun/bazaarr/MainActivity.kt`:

```kotlin
setOnChildScrollUpCallback { _, _ -> webView.canScrollVertically(-1) }   // before
setOnChildScrollUpCallback { _, _ -> true }                              // after
```

`init --force` writes the project again and undoes both: make them again after it.

## 5. Build the signed APK

**You only:** asks for the passwords again.

```bash
cd ~
npx solana-mobile@latest webshell build bazaar-shell
```

The APK is written to:

```
~/bazaar-shell/app/build/outputs/apk/release/app-release.apk
```

If the build fails, run it again with `--stacktrace` and paste the error into chat (it contains no secrets).

## 6. Check the signature

```bash
"$APKSIGNER" verify --print-certs ~/bazaar-shell/app/build/outputs/apk/release/app-release.apk
```

It should print the signer's certificate and no errors. Keep the SHA-256 digest it shows in the record (section 10): every future build must show the same one.

## 7. Install and open it

```bash
APK=~/bazaar-shell/app/build/outputs/apk/release/app-release.apk
npx solana-mobile@latest device install "$APK"
```

Or with adb directly (`-r` replaces an installed copy and keeps its data):

```bash
"$ADB" install -r "$APK"
```

Open it from the phone's app drawer, or:

```bash
"$ADB" shell monkey -p fun.bazaarr -c android.intent.category.LAUNCHER 1
```

Remove it:

```bash
"$ADB" uninstall fun.bazaarr
```

An install refused with "signatures do not match" means a copy signed with another key is on the device: uninstall it first.

## 8. Test before submitting

Watch the app's log while testing:

```bash
"$ADB" logcat | grep -iE "fun.bazaarr|chromium|console"
```

On the installed app, check every line:

- [ ] Icon and name "Bazaar" are right on the home screen
- [ ] Opens full screen on the island, nothing under the status bar or the gesture bar
- [ ] Connect wallet: the wallet app opens, approve, and you return to the same screen, connected
- [ ] Open and close a Paper trade on each of the three farms
- [ ] Open and close one small Live trade, signed in the wallet app, returning to the game
- [ ] Switch a farm's market from the picker
- [ ] Read a fill receipt and the Town hall without zooming
- [ ] Set sail, tap a boat, read the boat panel
- [ ] Back closes an open panel. With nothing open, back shows "Leaving Bazaar?" and a second back closes the app
- [ ] Airplane mode on: "No connection. Your trades are safe on Phoenix. Reconnecting." Off: the game carries on
- [ ] Lock the phone for a minute, unlock: the game carries on without a reload
- [ ] An outside link (a news card's Read link, an explorer link) opens in the browser, and Back returns to the game
- [ ] One-tap with email (Privy) works inside the app, or note that it does not
- [ ] The game stays smooth on the island (about 30 frames a second)

The portal also requires the APK to support arm64-v8a and be under 2 GB. The shell has no native code, so both hold.

## 9. Updates

| What changed | What to do |
| --- | --- |
| The web game | Deploy to Vercel. Players get it on next open. No APK, no review |
| The shell: name, icon, start address | Raise `SOLANA_MOBILE_VERSION_CODE` (and the version name) in `~/bazaar-shell/gradle.properties`, run section 5 with the same keystore, check section 6 shows the same digest, submit as a New Version in the Publisher Portal |
| Listing text or images | Edit in the Publisher Portal |

Every update needs a higher version code than the last and the same key. A Google Play release, if ever, needs a different key.

## 10. The record to keep

Write this in a private note (your password manager is a good place) the day the first APK is built. It is all needed for the first update, which may be months later.

| Item | Value |
| --- | --- |
| Application id | `fun.bazaarr` |
| Keystore file | `bazaar-dappstore.keystore` |
| Key alias | `bazaar` |
| Certificate SHA-256 (from section 6) | |
| Backup 1 location | |
| Backup 2 location | |
| Publisher wallet public address | |
| First build date | |

## Never

- Paste a keystore password, the keystore file, or the publisher wallet's recovery phrase into chat, Claude Code, a repo, Vercel or a screenshot.
- Keep the keystore inside `bazaar` or `bazaar-shell`. `bazaar` ignores `*.keystore` and `*.jks`; if `bazaar-shell` becomes a git repo, add both to its `.gitignore` too.
- Make a new keystore for an update. The store will refuse it.
