# Bazaar — Execution Checklist

Source of truth: [Bazaar: implementation spec](https://claude.ai/artifact/FPsr3nM5x63A7jEyFDEq3q). This file tracks what is done and what's next.

- **Feature complete:** end of 4 Dec 2026
- **Submit by:** 8 Dec 2026, 15:00 UTC (the reported close is 21:00 UTC)
- **Rule:** one step at a time. Don't start a step until the previous step's "Done when" check passes. Commit after every passed step.

Owners: **CC** = Claude Code · **Chat** = Claude in chat · **Design** = Claude Design · **O** = Oghenekparobor

---

## Day 0 — 2 Dec (tonight): prep, no code

These steps unblock Day 1. Spike B (step 3) stalls if any of them are missing.

- [ ] **O** Create a fresh Solana wallet for testing (Phantom or Solflare). Don't use the main wallet.
- [ ] **O** Fund it with about 0.05 SOL for fees and 10–15 USDC (5 for the spike, the rest for the live trade on the public URL).
- [ ] **O** Get a Helius mainnet API key (free hackathon plan). Keep it out of the repo.
- [ ] **O** Have GitHub and Vercel accounts ready, logged in on this machine (`gh auth status`).
- [ ] **O** Check that phoenix.trade loads from your region (open question 7). Use the result at step 4.
- [ ] **O** Open the hackathon dashboard and note the exact deadline and video length limit.
- [ ] **O** Choose the CC0 isometric town pack and download it (for Design and the art fallback).
- [ ] **Design** Brief Claude Design now so step 7 can run in parallel with steps 5–6.

---

## Day 1 — 3 Dec: a paper trade plays out on screen

### Step 1 — Scaffold · CC, O
- [x] `git init`, Next.js (App Router) + TypeScript + Tailwind
- [x] Add `SPEC.md` (spec exported as Markdown) and this checklist
- [x] `.gitignore` includes `.env.local`; `.env.example` lists `NEXT_PUBLIC_RPC_URL`, `NEXT_PUBLIC_PHOENIX_API_URL`, `NEXT_PUBLIC_DEFAULT_MODE`
- [x] Create the folder layout from the spec (`app/ engine/ game/ ui/ store/`, `public/assets/`)
- [x] Push to a public GitHub repo
- **Done when:** localhost:3000 shows a blank page, and the repo is on GitHub.

### Step 2 — Spike A: price feed · CC
- [x] CC reads `docs.phoenix.trade/llms.txt` and the market data pages first
- [x] `/spike` prints live SOL, BTC, ETH mark prices from the Phoenix public API
- **Done when:** three prices tick on screen for one minute.

### Step 3 — Spike B: live path · CC, O
- [x] CC reads the Rise, Trader Onboarding, Collateral, Orders, and Margin docs, plus the `Ellipsis-Labs/rise-public` TS examples
- [x] CC takes signatures from the installed `@ellipsis-labs/rise` package, not from memory
- [x] `/spike` buttons, each printing its tx signature:
  - [x] Connect
  - [x] Register (builder-driven, player wallet as fee payer)
  - [x] Deposit 5 USDC
  - [x] Open the smallest SOL long
  - [x] Close
  - [x] Withdraw
- [x] While running it, O logs: number of wallet approvals per action, any errors word for word, and min order size / max leverage per market
- **Done when:** six confirmed transactions, or a precise error to act on.

### Step 4 — Decision gate · Chat
Answer each question from the Spike B results:
- [x] Can the player's wallet pay the registration fee? **Yes.** Wallet is fee payer + rent payer; Phoenix's API co-signs (`sendRegisterIxs`). No server of ours.
- [x] Does registration or deposit need a Phoenix login session? **No.** No JWT for register, deposit, orders, withdraw or snapshot.
- [x] How many approvals do deposit and withdraw take? **One each.** Register is a separate approval: first load = 2 unless bundled (try in step 12).
- [x] Can conditional (trigger) orders be placed from the SDK? **In the SDK, untested:** `ixs.buildPlacePositionConditionalOrder` (+ `buildCreateConditionalOrdersAccount`). First thing to prove in step 12; fallback if it fails.
- [x] Is a liquidation price reported per position? **Yes:** `subaccounts[0].margin.positions[SYM].liquidationPrice` (`ui` = `-1` when none, e.g. under 1x).
- [x] Min order size and max leverage? SOL lot = 0.01 SOL; 0.05 SOL (~$3.60) filled fine. Max leverage SOL 25x, BTC 40x, ETH 25x.
- [x] Is Phoenix available from O's region? **Yes** (all six txs landed). Judges' regions unknown; the Paper mode covers them.
- **Done when:** a written go, or a switch of plan. ✅ **GO on Phoenix (2 Dec).**
- ⛔ **Cut line:** if the live path isn't proven, switch to Pacifica (testnet) or go paper-first now. Don't carry the doubt into Day 2.

### Step 5 — Core types and maths · CC
- [x] `types.ts`: the interface exactly as in the spec
- [x] `math.ts`: notional, size, pnl, liqPrice, flood, stop/TP presets. Pure functions.
- [x] `mapping.ts`: crowd (−0.5%…+0.5% → 0–12 buyers), mood, chest, flood stages (0.5 clouds, 0.75 rain and rising water, 1 washed away)
- [x] `priceFeed.ts`: subscribe, change60s, candles, max leverage
- [x] Unit tests cover the worked example: 100 USDC, 20x long at 200 → liq 192, flood 0.50 at 196, 0.75 at 194, liquidated at 192, stop 195, TP 205; at 1x, no flood
- **Done when:** tests pass.

### Step 6 — Paper engine + /debug · CC
- [x] 1,000 paper USDC at home; load and take home are instant
- [x] Fills at mark; m = 0.01; on each tick, check bell → gutter → liquidation, in that order
- [x] `open` rejects if a position exists, if collateral > marketUsdc, or if leverage > the market max
- [x] localStorage persistence (try/catch) and a Reset button
- [x] `/debug`: buttons plus raw state numbers
- **Done when:** open, gutter, bell, close, and liquidation all show correct numbers.

### Step 7 — Design (parallel with 5–6) · Design
- [ ] Market scene at 1440×900 with all sprites placed
- [ ] HUD and six panels (Trip, Load coins, Gutter/Bell, Watchtower, Summary, Live warning)
- [ ] Transparent PNGs or a sprite sheet, named to match the sprite table
- **Done when:** scene mock, panels, and sprite files are delivered.
- ⚠️ One design pass only. Fill any missing sprite with the tile pack or simple shapes.

### Step 8 — MarketScene · CC
- [x] Phaser scene: home, road, three stalls with live price tags, flood edge, watchtower
- [x] Trader walk with backpack, cart, and caravan sprites
- **Done when:** clicking a stall and pressing Send trader walks the avatar to it.

### Step 9 — Trip panel and store wiring · CC
- [x] Zustand `gameStore`. Scene and HUD read only the store, never an engine.
- [x] Trip panel: side, coins slider, load size; summary of size, flood price, coins at risk
- [x] Crowd and chest bound to engine state, refreshed at 1 Hz with eased animation; USDC number always visible
- **Done when:** a paper trade shows crowd and chest moving with price.

### Step 10 — Flood and wash-away · CC
- [x] Clouds, rain, rising water, washed-away stall
- [x] Summary panel on every ending (reason, coins in, coins out, P&L)
- **Done when:** a 20x paper trade can be watched from first clouds to washed-away stall.

- [x] **End of Day 1:** everything committed and pushed

---

## Day 2 — 4 Dec: a live trade, deployed

### Step 11 — Gutter and bell · CC
- [x] Presets f = 0.25/0.50/0.75 and g = 0.25/0.50/1.00, each shown as coins and as a price
- [x] Gutter channel and bell sprites; "Gutter held" and "Bell rang" endings
- **Done when:** both endings play correctly in Paper.

### Step 12 — Phoenix engine · CC
- [x] `phoenixEngine.ts` built from the spike code, behind `TradingEngine`
- [x] On connect, detect a missing trader account; first `loadCoins` registers, then deposits
- [x] `busy` is set while waiting for the wallet and confirmation; the scene changes only after confirm
- [x] Liquidation detected when the position vanishes from trader state → `lastClose.reason = liquidated`
- [x] Each failure has its own plain message: wallet rejected, no SOL for fees, low USDC, below min order, RPC timeout
- **Done when:** `/debug` runs the same buttons in Live with real transactions.
- ⛔ **Cut line (midday):** if step 12 isn't passing, drop step 14 and give the time to Live.

### Step 13 — Live UX · CC
- [x] Paper/Live switch (clear colour difference; blocked while a position is open)
- [x] Live warning shown once
- [x] Wallet button (any Wallet Standard wallet)
- [x] Load coins dialog with silent first-time setup (one sentence of explanation)
- [x] Errors shown in the HUD
- **Done when:** a fresh wallet goes from connect to an open trade inside the game.
- ⛔ **Cut line (16:00):** if a live trade doesn't run in-game, deploy Paper with Live marked "coming", and finish Live on the buffer days.

### Step 14 — Watchtower · CC
- [x] lightweight-charts, last 60 min, lines for entry, gutter, bell, and flood
- **Done when:** the chart shows price with all four lines.

### Step 15 — Deploy · O, CC
- [ ] Vercel project, env vars set
- [ ] Helius key restricted to the Vercel domain and localhost
- [ ] One full live trade on the public URL (connect → load → open → gutter or bell → close)
- **Done when:** the public URL works in a clean browser profile.

### Step 16 — README, video, submission · O, Chat
- [ ] Covered in the Submission section below
- **Done when:** submitted on the hackathon site.

---

## Day 3 — 3 Dec: farm rework (scene only; engines, maths and Phoenix code untouched)

### Step 17 — Rename to spec names · CC
- [x] Code already used `flood`, `setGutter`, `"gutter"`; remaining spike labels and comments renamed
- **Done when:** tests pass and the app runs as before.

### Step 18 — Farm scene design · Design
- [ ] Scene mock and sprite files (farms, sales desk, workers, produce piles, cash stack, storm)
- Until then: placeholder shapes under the spec's sprite names in `src/game/sprites/manifest.ts`; set `file` to swap a PNG in.
- **Done when:** mock and sprite files delivered.

### Step 19 — Scene swap · CC
- [x] Three farms with price tags (maize field SOL, cattle pen BTC, tree lot ETH), one sales desk, cash stack replaces the chest, buyers queue left of the desk, flood and gutter target the active farm, liquidation washes away farm and desk
- **Done when:** a paper trade shows buyer queue, cash stack and flood on the new scene.

### Step 20 — Harvest crew and produce pile · CC
- [x] Crew size from leverage (1x → 1, ≤5x → 2, above → 3), a work action per farm, pile on fill (three sizes), IOU crates for shorts
- **Done when:** opening at 1x, 5x and 20x shows 1, 2 and 3 workers and a pile.

### Step 21 — Carriers · CC
- [x] Two carriers loop pile ↔ desk while a position is open; everyone walks home on close
- **Done when:** carriers start on open and stop on every ending.

### Step 22 — Respawn, wording, redeploy · CC, O
- [x] Crops harvested and regrowing on the active farm; panel and HUD say farm, crew size, Start harvest
- [ ] **O** Redeploy and check the public URL in Paper and Live
- **Done when:** public URL shows the farm scene in Paper and Live.

---

## Buffer — 5–8 Dec

- [ ] Finish anything cut at the Day 2 cut lines (Live first, then the Watchtower)
- [ ] Bug fixes from a full playthrough in Paper and Live
- [ ] Optional, only if everything above is done: the first item from the "cut from v1" list (rent collector / funding)

---

## Submission — by 8 Dec, 15:00 UTC

- [ ] Confirm the exact deadline on the hackathon dashboard on the day
- [ ] Public GitHub repo with commit history from the hackathon period
- [ ] Public Vercel URL opens in Paper mode with no wallet needed
- [ ] One full live trade recorded on the public URL
- [ ] Demo video: pitch → 20x paper trade washed away → live trade → watchtower (within the length limit)
- [ ] README: what it is, how to play, the mapping table, how Phoenix is used, what's next
- [ ] Helius key restricted
- [ ] Final name and a one-sentence description
- [ ] Submitted

---

## Log

| Date | Step | Result / decision |
| --- | --- | --- |
| 4 Dec | U1–U7, N1–N3 | Three farms trade at once, each on any Phoenix market with its own coins (SPEC-UPDATE-1.md, SPEC-UPDATE-2.md, Market Day v15). Live uses one isolated account per farm (91, 92, 93). The Chief's news brings village reports, market hours, company reports and macro dates; `data/macro-dates.json` is kept by hand. Checked in Paper: two trades at once, Pack up all, a stop loss and its report, phone size. **O** still to do: two small Live trades at once; run `db/schema.sql` again, or the log refuses every market except SOL, BTC and ETH. Headlines (N4–N8) are built and switched off (`NEWS_HEADLINES_ENABLED`) until the licence check; tested with stand-in answers, not yet with the real providers. Company results dates come from Phoenix, so the `calendar_events` table and its daily job were not needed. The World still shows SOL, BTC and ETH only |
| 3 Dec | 59–65 | Analytics built (SPEC-ANALYTICS.md): `/api/track`, nightly check, `/admin`, Mixpanel events, Settings and privacy. Tested on a local Postgres with real mainnet trades; one overnight stop loss was found and confirmed. Answers to the spec's open questions: Phoenix's history carries each fill's signature; it does not mark builder fills, but the transaction does (`fills.routed`). Differences from the spec: fills are keyed by signature and wallet, because one Phoenix transaction can close two players' trades; a report that Phoenix's history does not back is removed at night; only signed sign-in attempts count towards the lockout. **O** still to do: add Postgres in Vercel, run `db/schema.sql`, set the five server settings, create the Mixpanel project |
| 3 Dec | Optimization | Re-checked after the Town hall and Privy work: wallet balance reads are shared and stop in hidden tabs, long record lists draw only what is on screen, and the Phoenix history reader loads only when needed. |
| 3 Dec | 44–52 | Town hall and the Privy one-tap wallet built (SPEC-TOWNHALL-PRIVY.md, v14 island). Records read from Phoenix for Live and from this device for Paper. The wallet interface signs only, because the engine simulates and sends. Checked with a public trader's history, a Paper trade and a fake one-tap wallet that refuses to sign. NOT yet done: real Privy sign-in and one-tap trade (needs `NEXT_PUBLIC_PRIVY_APP_ID`), and the Live check with Solflare (step 49). Left out: buying with a card. |
| 3 Dec | Phone | Coins panel folds into a floating button; the trade panel folds to the trade, a chart icon and the storefront total; two fingers rotate the island; the trade panel slides open and closed |
| 3 Dec | Help | Added wind, stampedes, rival crews, crew changes, the lookout and the World; toll entry names the Bazaar fee |
| 3 Dec | Analytics | Vercel Analytics added to every page |
| 3 Dec | Speed | Island frame 70 ms to 15 ms (tinted trees, foam and terrain drawn from decoded bitmaps). Phoenix SDK and chart library load only when needed. Sprites in lossless WebP, cached by the browser. World page: skeletons, data requested before the code loads, off-screen cards not drawn. Timeouts on outside reads |
| 3 Dec | R53 | Builder route facts, read from mainnet without sending anything: ordinary accounts can be routed, one wallet approval, rate cap 10 bps, rate can be changed later. Market fills report the exchange fee alone; stop-loss and take-profit fills report both fees as one number |
| 3 Dec | R55-R57 | Builder fee built: Paper charges it, Live routes orders once a registered builder address is set, closes and stops fall back to plain orders. Shown in the trade panel, at the gate, in the HUD and in the summary; "What the troll collects" added. Not yet traded in Live: needs R54 |
| 3 Dec | 32–34 (part) | Extra crew and send part home, Paper and Live, with a Crew panel, gate trips and summary lines. Paper checked end to end; Live needs a small real test. Traps not built |
| 3 Dec | 31 | Phoenix facts: limit orders work on the shared account (maker fee 0.005%, taker 0.035%); stop loss and take profit can be attached to them; our guards cover 100% of whatever is open, so resizing needs no change; part closes use the reduce-only flag |
| 3 Dec | Charts | Lookout and farm panels show candles at 1m, 5m, 15m, 1h, 4h and 1d; any farm's chart can be enlarged. All Phoenix reads go through one paced queue (no more 429s on page load) |
| 3 Dec | 29–30 | Weather: wind (volatility), stampede (sudden move) and crowded row (funding), with tests, readings and force buttons in debug, island scene and panel lines |
| 3 Dec | 35–40 | The World: every open SOL, BTC and ETH position on Phoenix (about 750 farms) read straight from chain, no crawler or database. Map, visit, copy into the trip panel, favourites with notices. Checked 40 liquidation prices against Phoenix: 37 within 1%. Boards and town not built |
| 3 Dec | Trade bar | Desktop trade bar: two separated rows, and folds to one line that keeps profit, danger, guards and Pack up |
| 3 Dec | Fonts | Game UI uses Geist Sans everywhere instead of the pixel fonts (5 read as S in amounts); smallest text raised to 11–12 px |
| 3 Dec | C1, C3–C6 | Correction 1 (SPEC-CORRECTION-1.md) and the Market Day v13 island. Flood, storm, gutter, sandbags, goblins and bees are replaced by bears, fire, bull station, fence, toll troll and bandits; rain shows liquidity from the real Phoenix book. `src/engine` uses trading words only (`layers.test.ts`); old saves and Live records still load. Stop loss is now a share of the coins loaded (25/50/75%). 98 tests; checked in Paper: danger stages, stop held, burn-down on a short, fence, dry spell. Live not re-tested. Skipped (not built here): World, town, traps, wind, river level |
| 3 Dec | 26–28 | Market Day v11 scene and UI. Island: new 45-column map (home islet west, forest north, 3000×1900 world), toll gate, goblin camp, beehive; the crew walks home → gate and waits there until the order fills, then the gate opens, goblins take the toll (`~` when estimated) and bees steal the slippage; closes walk home through the gate; rent collector walks to the storefront desk every visit; sandbag worker + rings around the farm; gutter builder digs a trench to the sea; flood pool from risk 0.6, storm clouds / rain / lightning, shield over the storefront fills toward take-profit, lookout on fire with no gutter. Beats are keyed on store event times (lastFill.at, rent.lastVisit.at, sandbags, lastClose.at), so a reload never replays them. Store: open passes the shown mark, pack up passes it too, addSandbags (25/50/100% of the first load; Paper tops up from home), net ending, crew 1–3, default ×5, toll/rent rates per market. UI: ledger Takings = net with "price · costs", Rent · funding with next-visit countdown, Shield + Sandbags buttons; trade sheet ×1/×5/×20 with crew, toll and rent estimates; guard sheet Gutter / Shield / Sandbags (Live: 1-approval deposit note); summary with price, tolls, rent, bees and net; TOLL busy banner; help and intro copy. Verified in Paper in the browser (open, sandbags, trench, pack up: −0.26 net = +0.22 − 0.48 − 0.0001). Tower opens the 60-min chart (no separate Lookout sheet yet). Live untested |
| 3 Dec | 23–25 | Add-ons engine (SPEC-ADDONS.md, added beside SPEC.md with the step 23 Phoenix report). Contract: Position gains sandbagsUsdc, feesPaid, fundingPaid, netPnl, slippageUsdc; EngineState gains lastFill (FillReceipt) and rent; lastClose splits price result, fees, funding, slippage; addSandbags, close(expectedPrice), feed getFunding / getTakerFeeRate / estimateFill (public order book). Paper: Phoenix taker rate (3.5 bps, 5 bps fallback), fills by walking the live book, rent visits every 300 s from the live hourly funding rate, sandbags from coins at market, liquidation from margin. Live: real toll read from Phoenix fills (estimate until they appear), bees from fill vs quoted mark, rent estimated from the rate (`~`), sandbags = 1-approval deposit from home (cross margin). Stacks now ×1/×5/×20 (crew 1/2/3). 92 tests pass incl. every worked-example row. Live not yet tried with a real trade |
| 3 Dec | Market Day | New design (ext/Market Day v8) ported. Phaser scene removed; `game/island` draws the Tiny Swords island on a canvas (stepped terrain, rotation Q/E, pan/pinch/wheel zoom, clouds, sheep, storefront castle) driven by the store. Farms: tree park (lumber) BTC, meat farm ETH, gold mine SOL. A farmer fills a pile, 1 farmhand (2 from ×5) carries to the storefront, customers buy faster in profit; the flood rises from the east edge over the last 30% before liquidation. UI rebuilt in the design style (Pixelify Sans / Silkscreen): Paper/Live switch, purse with Load coins, wallet button, camera buttons, Ledger HUD with Gutter / Bell / Pack up, side sheets (trade, load, guards, farms, storefront, help, wallet), toast, first-visit intro, restyled summary. Decisions: one position at a time (engines unchanged); stacks ×1/×2/×5/×10; gutter and bell at 2/5/10% from entry, chosen on the trade sheet and placed with one new `setGuards` call after the fill (one extra wallet approval in Live); toast plus summary on every ending. Verified in Paper: ×10 meat long with −2% gutter / +5% bell, bell rang at +5% (+80.86); ×10 gold long with no guards flooded (−181.94). 81 tests pass, build clean. Not checked yet: phone layout, Live on the new UI |
| 3 Dec | 17–22 | Farm rework from spec doc rev 90. Code: three farm plots (maize SOL / cattle BTC / tree lot ETH) with price tags, one sales desk with cash stack, bell and buyer queue; crew of 1/2/3 workers by leverage walks out, works the plot (tool swing, crops harvested and regrowing), pile appears on fill (IOU crates for shorts), two carriers loop pile ↔ desk, everyone walks home on close; liquidation floods farm then desk. Store renamed trader→crew, stall→farm, chest→cash; UI says farm / crew size / Start harvest. Verified in Paper: 20x maize long restored after reload (3 workers, pile, carriers, queue) and washed away −100; 5x cattle short (2 workers, IOU pile, angry buyers) packed up +0.01. Fixed: Phaser chain-level `delay` never started the chain (2nd/3rd workers stuck at the door). Art (step 18) still placeholders. 78 tests pass. Redeploy is O's |
| 3 Dec | Mobile | Responsive: canvas fills the screen (Phaser RESIZE) and the camera frames the market per shape (whole world on wide screens; home, watchtower and stalls on phones, price tags scaled up). Trip panel is a bottom sheet with a pinned Send button on phones; HUD wraps to two rows; trade bar keeps good, now, PnL, flood and buttons; gutter/bell popovers, dialogs, Summary and watchtower fit 390 px; Chart button on phones. /debug and /spike 404 in production. Checked at 390×844, 844×390 and desktop |
| 3 Dec | 14 | Done. Watchtower (click the tower): lightweight-charts v5, 60 min of Phoenix 1m closes + live ticks, tabs per good, entry/gutter/bell/flood price lines; lines within 15% stretch the scale, farther ones are listed as off the chart. Verified: 20x paper trade shows all four lines; 1x live short shows entry with gutter/flood off-chart. Also fixed: a live position closed elsewhere (another tab) was reported as washed away −3.00; endings now come from Phoenix fills (reason + PnL net of fees), fallback only calls a flood if the mark reached it. 76 tests pass |
| 3 Dec | 13 | Done. Paper/Live switch (blue/red, red frame in Live, locked while the trader is out), one-time Live warning, wallet button, Load coins dialog (setup sentence on first load), busy line + error toast, trader waits at the stall until a live fill confirms. Player ran connect → load (incl. first-time Phoenix account setup) → open in-game on mainnet with a brand-new wallet (6zKt…dyKE), no errors. Paper flow re-checked. 72 tests pass |
| 3 Dec | 12 | Done. `/debug` has a Paper/Live switch + wallet; the same buttons ran live on mainnet (1x, ~4 USDC): open, gutter, bell, clear, pack up (`manual`), and a bell that fired on its own — Phoenix fill `ExecuteConditionalOrders` 4Db4Wo9x…, ending `bell`. Realized figures match Phoenix's fill history (fees included, 6 decimals). Coded + unit-tested but not run live: first-time registration (account already existed) and liquidation detection. 72 tests pass |
| 2 Dec | Theme | Fire → storm, per the updated spec doc: flood (clouds ≥0.5, rain and rising water ≥0.75, stall washed away), gutter replaces firebreak (`setGutter`, reason `gutter`). Code, tests, placeholder art and SPEC.md renamed; both endings re-checked in Paper (washed away −100, gutter held −75) |
| 2 Dec | 11 | Done. Firebreak/Bell buttons in the HUD bar, presets shown as coins and price; dug line across the fire's path (fire front stops short of it), bell hung on the stall. Verified in Paper: firebreak held at $70.24 = −50.00 USDC, bell rang at $72.91 = +25.00 USDC. Also fixed: paper save was clobbered by a second tab (/debug) — ticks no longer save, and tabs adopt each other's saved changes |
| 2 Dec | 10 | Done. Fire front advances from the fire edge (smoke ≥0.5, flames ≥0.75); liquidation burns the stall down (burning → burnt, stays until next trip); Summary panel for all four endings. `?debug=1` adds price nudges with a SIMULATED PRICE badge (60 s change recomputed on nudged marks). Verified: 20x ETH short burned at +4%, −100 USDC |
| 2 Dec | 9 | Done. Paper engine behind the store; trip panel with 60 s sparkline + plain-numbers summary; crowd (count + mood) and chest (5 steps + eased USDC label) bound to engine state; HUD bar with Pack up; open stall restored after reload. Paper Send trader auto-loads the shortfall from home until the Load coins dialog (step 13) |
| 2 Dec | 8 | Done with placeholder shapes (art not delivered yet). Sprite keys follow the spec table in `src/game/sprites/manifest.ts`: drop a PNG in `public/assets/` and set its `file` to swap it in. Phaser 3.90 needs `import * as Phaser` |
| 2 Dec | 6 | Done. Paper engine + /debug (live prices with a debug-only nudge). Liquidation, firebreak, bell, pack up and reload all checked by hand; 62 tests pass |
| 2 Dec | 5 | Done. 38 unit tests pass (`npm test`), incl. the worked example, short side, Phoenix `-1` liq price, crowd/chest/fire mapping, feed reconnect + candles. Live feed checked against Phoenix. Watchtower uses candle `markClose` |
| 2 Dec | 4 | **GO on Phoenix.** All seven questions answered above. Carry into step 12: read size from `basePositionLots` (`basePositionUnits` is optional), withdraw ≤ `margin.withdrawableQuoteCollateral`, register with `maxPositions: 32`, try bundling register + first deposit, prove TP/SL first |
| 2 Dec | 3 | Done on mainnet, one approval each: [register](https://solscan.io/tx/2KJmCjRmpoe52seWECg4Bmny2BcixYmiwTLNd3LhwHF7DS5wXPVr6voLyRZP3hrCWcQEQ3Ka8m7zzhhyZqp5y8fL), [deposit 5](https://solscan.io/tx/4er28eGdTRVYt5cJqyX7c1WgQNRCndSwfzmnkgipVZv1VW3qHBF89ep1zaxsiQwJZkwoonJEE7JWmK2FRmhfNBTT), [open 0.05 SOL](https://solscan.io/tx/cxWLPywSXsspugPg8jYFjTX5YUqp5jDujDg3SX2bU6FfMiXSiosMhPjxYZaH4qMWgHmxuiBSTcSpQ9PRgZynMyy), [close](https://solscan.io/tx/5WViVQvPcuH2MM6oWsKT3C3TrZoAf98S7wtbPCBD3WvVH8ZfoY7aeggfEudiFdkHJtzVCE2cbHMzJNk1hP1EDzSp), [withdraw](https://solscan.io/tx/4QLPuhVGvVdn2TSPpWuCeEaVfPsGFgucyo5GjtR37foJzdmeqtocTpcsMSHYd7yDFwMHjEGTgXoMnuBmbKoiy64L). Registration needs ~0.04–0.065 SOL rent (failed at 0.018 SOL). Round-trip fee ≈ 0.0025 USDC on 0.05 SOL |
| 2 Dec | 2 | Done. Symbols `SOL`/`BTC`/`ETH`. WS `wss://perp-api.phoenix.trade/v1/ws`, channel `marketStatsV2`, ~1 msg/s. CORS `*`, no key. Max leverage SOL 25x, BTC 40x, ETH 25x (first `leverageTiers` entry). Min order size not in docs yet |
| 2 Dec | 1 | Done. Next 16.4.6 + React 19.3 + Tailwind 4.3. Repo: github.com/oghenekparobor/bazaar (public) |
