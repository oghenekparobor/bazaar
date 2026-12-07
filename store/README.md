# Solana dApp Store (docs/SPEC-STORE.md)

| Item | Value |
| --- | --- |
| Application id | `fun.bazaarr` (permanent, case-sensitive, must match the Publisher Portal) |
| App name | Bazaar |
| Start address | `https://www.bazaarr.fun/?shell=seeker` |
| Shell project | `../bazaar-shell` (beside this repo, no secrets in it) |
| Keystore | `../keys/bazaar-dappstore.keystore`, alias `bazaar`. Never in a repo. Two offline backups |
| First version | versionCode 1, versionName 1.0.0 |

`seeker-manifest.json` is the web manifest the shell is made from: the site's own manifest is for browsers and starts at `/`.

Build the shell (run in your own terminal: it asks for the keystore passwords, which only you type):

```bash
cd ..   # the folder that holds this repo
npx solana-mobile@latest webshell init bazaar-shell \
  --manifest bazaar/store/seeker-manifest.json \
  --url "https://www.bazaarr.fun/?shell=seeker" \
  --app-name Bazaar \
  --application-id fun.bazaarr \
  --version-code 1 --version-name 1.0.0 \
  --keystore-path ../keys/bazaar-dappstore.keystore \
  --keystore-alias bazaar
npx solana-mobile@latest webshell build bazaar-shell
"$ANDROID_HOME"/build-tools/36.0.0/apksigner verify --print-certs bazaar-shell/app/build/outputs/apk/release/app-release.apk
```

For a shell update: raise `SOLANA_MOBILE_VERSION_CODE` (and the version name) in `bazaar-shell/gradle.properties`, build again with the same keystore, submit as a New Version.
