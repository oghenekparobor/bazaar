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
- [ ] CC reads the Rise, Trader Onboarding, Collateral, Orders, and Margin docs, plus the `Ellipsis-Labs/rise-public` TS examples
- [ ] CC takes signatures from the installed `@ellipsis-labs/rise` package, not from memory
- [ ] `/spike` buttons, each printing its tx signature:
  - [ ] Connect
  - [ ] Register (builder-driven, player wallet as fee payer)
  - [ ] Deposit 5 USDC
  - [ ] Open the smallest SOL long
  - [ ] Close
  - [ ] Withdraw
- [ ] While running it, O logs: number of wallet approvals per action, any errors word for word, and min order size / max leverage per market
- **Done when:** six confirmed transactions, or a precise error to act on.

### Step 4 — Decision gate · Chat
Answer each question from the Spike B results:
- [ ] Can the player's wallet pay the registration fee? (If not: one Vercel serverless fee-payer function.)
- [ ] Does registration or deposit need a Phoenix login session? (If yes: sign-a-message login once per session.)
- [ ] How many approvals do deposit and withdraw take? (If more than one: bundle them, or explain in the dialog.)
- [ ] Can conditional (trigger) orders be placed from the SDK? (If not: the in-browser fallback, labelled in the HUD.)
- [ ] Is a liquidation price reported per position, or only account margin?
- [ ] What are the min order size and max leverage for SOL, BTC, and ETH?
- [ ] Is Phoenix available from O's region and the judges' regions?
- **Done when:** a written go, or a switch of plan.
- ⛔ **Cut line:** if the live path isn't proven, switch to Pacifica (testnet) or go paper-first now. Don't carry the doubt into Day 2.

### Step 5 — Core types and maths · CC
- [ ] `types.ts`: the interface exactly as in the spec
- [ ] `math.ts`: notional, size, pnl, liqPrice, fire, stop/TP presets. Pure functions.
- [ ] `mapping.ts`: crowd (−0.5%…+0.5% → 0–12 buyers), mood, chest, fire stages (0.5 smoke, 0.75 flames, 1 burn)
- [ ] `priceFeed.ts`: subscribe, change60s, candles, max leverage
- [ ] Unit tests cover the worked example: 100 USDC, 20x long at 200 → liq 192, fire 0.50 at 196, 0.75 at 194, liquidated at 192, stop 195, TP 205; at 1x, no fire
- **Done when:** tests pass.

### Step 6 — Paper engine + /debug · CC
- [ ] 1,000 paper USDC at home; load and take home are instant
- [ ] Fills at mark; m = 0.01; on each tick, check bell → firebreak → liquidation, in that order
- [ ] `open` rejects if a position exists, if collateral > marketUsdc, or if leverage > the market max
- [ ] localStorage persistence (try/catch) and a Reset button
- [ ] `/debug`: buttons plus raw state numbers
- **Done when:** open, firebreak, bell, close, and liquidation all show correct numbers.

### Step 7 — Design (parallel with 5–6) · Design
- [ ] Market scene at 1440×900 with all sprites placed
- [ ] HUD and six panels (Trip, Load coins, Firebreak/Bell, Watchtower, Summary, Live warning)
- [ ] Transparent PNGs or a sprite sheet, named to match the sprite table
- **Done when:** scene mock, panels, and sprite files are delivered.
- ⚠️ One design pass only. Fill any missing sprite with the tile pack or simple shapes.

### Step 8 — MarketScene · CC
- [ ] Phaser scene: home, road, three stalls with live price tags, fire edge, watchtower
- [ ] Trader walk with backpack, cart, and caravan sprites
- **Done when:** clicking a stall and pressing Send trader walks the avatar to it.

### Step 9 — Trip panel and store wiring · CC
- [ ] Zustand `gameStore`. Scene and HUD read only the store, never an engine.
- [ ] Trip panel: side, coins slider, load size; summary of size, fire price, coins at risk
- [ ] Crowd and chest bound to engine state, refreshed at 1 Hz with eased animation; USDC number always visible
- **Done when:** a paper trade shows crowd and chest moving with price.

### Step 10 — Fire and burn-down · CC
- [ ] Smoke, flames, engulfing, burnt stall
- [ ] Summary panel on every ending (reason, coins in, coins out, P&L)
- **Done when:** a 20x paper trade can be watched from smoke to burnt stall.

- [ ] **End of Day 1:** everything committed and pushed

---

## Day 2 — 4 Dec: a live trade, deployed

### Step 11 — Firebreak and bell · CC
- [ ] Presets f = 0.25/0.50/0.75 and g = 0.25/0.50/1.00, each shown as coins and as a price
- [ ] Dug-line and bell sprites; "Firebreak held" and "Bell rang" endings
- **Done when:** both endings play correctly in Paper.

### Step 12 — Phoenix engine · CC
- [ ] `phoenixEngine.ts` built from the spike code, behind `TradingEngine`
- [ ] On connect, detect a missing trader account; first `loadCoins` registers, then deposits
- [ ] `busy` is set while waiting for the wallet and confirmation; the scene changes only after confirm
- [ ] Liquidation detected when the position vanishes from trader state → `lastClose.reason = liquidated`
- [ ] Each failure has its own plain message: wallet rejected, no SOL for fees, low USDC, below min order, RPC timeout
- **Done when:** `/debug` runs the same buttons in Live with real transactions.
- ⛔ **Cut line (midday):** if step 12 isn't passing, drop step 14 and give the time to Live.

### Step 13 — Live UX · CC
- [ ] Paper/Live switch (clear colour difference; blocked while a position is open)
- [ ] Live warning shown once
- [ ] Wallet button (any Wallet Standard wallet)
- [ ] Load coins dialog with silent first-time setup (one sentence of explanation)
- [ ] Errors shown in the HUD
- **Done when:** a fresh wallet goes from connect to an open trade inside the game.
- ⛔ **Cut line (16:00):** if a live trade doesn't run in-game, deploy Paper with Live marked "coming", and finish Live on the buffer days.

### Step 14 — Watchtower · CC
- [ ] lightweight-charts, last 60 min, lines for entry, firebreak, bell, and fire
- **Done when:** the chart shows price with all four lines.

### Step 15 — Deploy · O, CC
- [ ] Vercel project, env vars set
- [ ] Helius key restricted to the Vercel domain and localhost
- [ ] One full live trade on the public URL (connect → load → open → firebreak or bell → close)
- **Done when:** the public URL works in a clean browser profile.

### Step 16 — README, video, submission · O, Chat
- [ ] Covered in the Submission section below
- **Done when:** submitted on the hackathon site.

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
- [ ] Demo video: pitch → 20x paper trade burning down → live trade → watchtower (within the length limit)
- [ ] README: what it is, how to play, the mapping table, how Phoenix is used, what's next
- [ ] Helius key restricted
- [ ] Final name and a one-sentence description
- [ ] Submitted

---

## Log

| Date | Step | Result / decision |
| --- | --- | --- |
| 2 Dec | 2 | Done. Symbols `SOL`/`BTC`/`ETH`. WS `wss://perp-api.phoenix.trade/v1/ws`, channel `marketStatsV2`, ~1 msg/s. CORS `*`, no key. Max leverage SOL 25x, BTC 40x, ETH 25x (first `leverageTiers` entry). Min order size not in docs yet |
| 2 Dec | 1 | Done. Next 16.4.6 + React 19.3 + Tailwind 4.3. Repo: github.com/oghenekparobor/bazaar (public) |
