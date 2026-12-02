# Bazaar: implementation spec

## Summary

Bazaar is a web game where a working farm is a real perpetual futures position: Clash of Clans, but your farm is a perp.

- **What the player does:** connects any Solana wallet, picks a farm (SOL is a maize field, BTC is a cattle pen for meat, ETH is a tree lot), loads USDC coins, and sends a work crew to harvest and sell.
- **What is real:** every trade is a real order on Phoenix perps, signed by the player's own wallet with the player's own USDC. The game holds no funds and has no backend.
- **What is game:** price, profit, and liquidation risk are shown as a buyer queue, a cash stack on the sales desk, and a flood. Workers harvesting and carrying produce show that a trade is running. Nothing that carries meaning happens unless a number from the position or the price feed causes it.
- **Two modes, one switch:** Paper (fake balance, live Phoenix prices) and Live (real orders). Paper is the default so anyone can try it.
- **Event:** Solana Perps and Prediction Markets hackathon. Submissions close 8 December 2026, 21:00 UTC ([reported deadline](https://cryptobriefing.com/solana-hackathon-perps-prediction-markets/)).
- **Target:** feature complete by end of 4 December. The remaining days are buffer.
- **Working name:** Bazaar. Change freely before submission.

**Who does what**

| Role | Owner |
| --- | --- |
| Architecture, sequencing, prompts, debugging strategy | Claude in chat |
| All code, commands inside the repo | Claude Code |
| All visual design | Claude Design |
| Running commands, pasting prompts, wallet steps, browser testing, deploy | Oghenekparobor |

## Scope

v1 is one screen with three farms and one sales desk, where one farm works one position at a time, in paper or live mode.

**In v1**

- Wallet connect for any Solana wallet (Phantom, Solflare, Jupiter, Backpack) through the standard wallet connector.
- Three farms: SOL (maize field), BTC (cattle pen, sells meat), ETH (tree lot, sells logs).
- Long (produce pile in front of the farm) and short (empty crates with IOU tags, sold as pre-orders).
- Three crew sizes: 1 worker 1x, 2 workers 5x, 3 workers 20x, each capped at the market's own maximum leverage.
- Harvest crew, produce pile, carriers walking between pile and desk, buyer queue, cash stack, flood with three stages (thunderclouds, rain, rising water), farm washed away. Produce respawns, so the farm never runs out.
- Gutter (stop loss) and bell (take profit).
- Close position, load coins (deposit), take coins home (withdraw).
- Watchtower: a plain line chart with entry, gutter, bell, and flood lines.
- Paper and Live modes behind one switch.
- Silent first-time setup in Live mode: the game creates the player's Phoenix trading account inside the first deposit. No sign-up, no code, no visit to phoenix.trade.

**Hard limits in v1**

- One open position at a time, so one farm works while the other two stand idle. This keeps the flood unambiguous, because Phoenix registers new traders on a cross-margin account where all positions share one liquidation risk.
- Market orders only.
- Desktop Chrome first. Mobile layout is not a goal.

**Cut from v1, in the order they come back**

1. Rent collector (funding payments).
2. Gate toll and bandits (fees and slippage shown after each fill).
3. Sandbags (add margin).
4. Wind (volatility).
5. Traps (limit orders), stampede, crowded row, extra crew mid-trade (increase position), partial close.
6. Town building, leaderboards, visiting other players.
7. Privy or other embedded wallets for one-tap trades.
8. A second exchange engine (Jupiter Perps).

## Player flow

A new player goes from landing to a live trade in six steps, with at most three wallet approvals.

1. **Arrive.** The farm scene loads in Paper mode with 1,000 paper coins. No wallet needed. Prices are live.
2. **Pick a farm.** Click the maize field, cattle pen, or tree lot. A panel opens with the live price and the last 60 seconds of movement.
3. **Set up the harvest.** Choose produce (long) or IOU pre-orders (short), choose coins to load, choose a crew of 1, 2, or 3 workers. The panel shows in plain numbers: position size, where the flood takes the farm (liquidation price), and the coins at risk.
4. **Start the harvest.** The crew walks from home to the farm. In Live mode the wallet asks for approval here. Work starts when the fill is confirmed: the crew harvests maize, slaughters cattle, or cuts trees, and the produce piles up in front of the farm. Carriers then walk produce from the pile to the sales desk and back, and buyers queue at the desk.
5. **Watch and defend.** Buyer queue, cash stack, and flood update every second. The player can dig a gutter, hang a bell, or climb the watchtower.
6. **Go home.** Click Pack up. The position closes, all workers walk home, and the cash stack goes into the vault with the final profit or loss.

**Switching to Live**

1. Player flips the Paper/Live switch. A dialog states that Live uses real USDC and real leverage, and that the farm can be washed away.
2. Player connects a wallet.
3. Player clicks Load coins and enters a USDC amount. On the first load only, the game adds account creation to the same flow. Approval one.
4. Player opens a trade. Approval two.
5. Player closes the trade. Approval three. Take coins home (withdraw) is a fourth approval whenever they choose.

**Endings a trade can have**

| Ending | Cause | What the player sees |
| --- | --- | --- |
| Packed up | Player closed | Workers walk home, cash stack goes into the vault |
| Bell rang | Take profit hit | Bell rings, workers walk home with a full cash stack |
| Gutter held | Stop loss hit | Water drains away at the gutter, workers leave with what is left |
| Washed away | Liquidated | Farm and desk are washed away, the cash stack is gone, a plain summary of what was lost |

## Game mapping

Every event has one job and one data trigger. Three rules hold everywhere: the buyer queue means price, the cash stack means money, flood means danger. Two things are decoration and say only that a trade is running: carriers walking between pile and desk, and produce respawning on the farm.

| On screen | Job | Trigger and formula |
| --- | --- | --- |
| Maize field, cattle pen, tree lot | Market | `good` = SOL, BTC, or ETH |
| Coins loaded for the harvest | Collateral | `collateralUsdc` |
| Harvest crew of 1, 2, or 3 workers | Leverage | `leverage` = 1, 5, or 20, capped at market maximum |
| Produce pile in front of the farm | Long | `side = long` |
| Empty crates with IOU tags | Short | `side = short`. The desk sells pre-orders for produce not yet harvested |
| Crew harvesting maize, slaughtering cattle, or cutting trees | Position is open | `position != null` |
| Carriers walking from pile to desk and back | Decoration: a trade is running | Loop runs while `position != null`, at a fixed pace |
| Produce respawning on the farm | Decoration | None. A perp has no stock limit, so the farm never runs out |
| Buyer queue size | Price direction | `change60s` = (mark now / mark 60 s ago) - 1. Map -0.5% to +0.5% onto 0 to 12 buyers, clamped. Same for both sides |
| Buyer mood | Whether that direction helps you | Happy buyers when the move is in your favour. On a short with price rising, buyers wave IOUs |
| Cash stack on the desk | Live profit or loss | `unrealizedPnl` in USDC, number always visible, green above zero, red below |
| Flood | Liquidation risk | `flood` = adverse move so far / adverse move to liquidation, clamped 0 to 1 |
| Thunderclouds over the active farm | Early warning | `flood >= 0.5` |
| Rain and rising water | Serious danger | `flood >= 0.75` |
| Farm and desk washed away | Liquidated | `flood >= 1` in Paper, liquidation seen in trader state in Live |
| Gutter around the active farm | Stop loss | Mark crosses `stopPrice` |
| Bell by the desk | Take profit | Mark crosses `takeProfitPrice` |
| Workers walk home | Close | Position closed for any reason |
| Watchtower | Chart | Player opens it |

**Formulas**

```
notional      = collateralUsdc * leverage
size          = notional / entryPrice
pnl (long)    = size * (mark - entry)
pnl (short)   = size * (entry - mark)
flood (long)   = (entry - mark) / (entry - liqPrice)
flood (short)  = (mark - entry) / (liqPrice - entry)
```

**Gutter and bell presets.** The player picks in coins, the game converts to a price. `f` is the share of loaded coins the player accepts losing, `g` is the share they want to gain.

```
gutter presets     f = 0.25, 0.50, 0.75
bell presets       g = 0.25, 0.50, 1.00
stopPrice (long)        = entry * (1 - f / leverage)
stopPrice (short)       = entry * (1 + f / leverage)
takeProfitPrice (long)  = entry * (1 + g / leverage)
takeProfitPrice (short) = entry * (1 - g / leverage)
```

**Update rate.** Scene values refresh once per second from the engine state. Animations ease between values so nothing jumps.

## Architecture and stack

Everything runs in the browser. The game reads one trading interface, and two engines sit behind it.

```
Scene (Phaser) + HUD (React)
        |  reads state, calls actions
   Game store (Zustand)
        |
  TradingEngine interface  <---- PriceFeed (Phoenix public API)
     |              |
 PaperEngine    PhoenixEngine
 (in memory)    (Rise SDK + player's wallet + Helius RPC)
```

**Stack**

| Piece | Choice | Why |
| --- | --- | --- |
| App | Next.js (App Router) + TypeScript | Fast to deploy on Vercel |
| Scene | Phaser 3 | Sprites, tweens, and particles for rain out of the box |
| HUD and panels | React + Tailwind | Normal web UI over the canvas |
| State | Zustand | One store both the scene and HUD read |
| Wallets | `@solana/wallet-adapter-react` with Wallet Standard | Lists whatever wallet the player has installed |
| Perps | `@ellipsis-labs/rise` | Official Phoenix TypeScript SDK |
| Chart | `lightweight-charts` | Small, good enough for the watchtower |
| RPC | Helius | Free plan for hackathon participants |
| Art | One free CC0 isometric farm pack | No custom art in v1 |
| Hosting | Vercel | One-command deploy |

**Folders**

```
src/
  app/            page.tsx (game), spike/page.tsx, debug/page.tsx
  engine/         types.ts, paperEngine.ts, phoenixEngine.ts, priceFeed.ts, math.ts
  game/           MarketScene.ts, sprites/, mapping.ts (state -> crew, pile, carriers, queue, cash stack, flood)
  ui/             TripPanel, Hud, ModeSwitch, Watchtower, LoadCoinsDialog, Summary
  store/          gameStore.ts
public/assets/    tiles, workers, farms, produce, storm frames
SPEC.md           this document, exported as Markdown
```

**Environment variables**

| Name | Value |
| --- | --- |
| `NEXT_PUBLIC_RPC_URL` | Helius mainnet URL with the API key |
| `NEXT_PUBLIC_PHOENIX_API_URL` | `https://perp-api.phoenix.trade` |
| `NEXT_PUBLIC_DEFAULT_MODE` | `paper` |

The Helius key is visible in the browser because there is no backend. Restrict it to the Vercel domain and localhost in the Helius dashboard before sharing the link.

**Rules for Claude Code**

- `mapping.ts` and `math.ts` are pure functions with unit tests. The scene never does maths.
- The scene and HUD never import an engine directly. They only use the store.
- No secret keys in the repo. `.env.local` is git-ignored.

## Trading interface

Both engines implement this one contract, so the game behaves the same in Paper and Live.

```ts
export type Good = "SOL" | "BTC" | "ETH";
export type Side = "long" | "short";
export type Mode = "paper" | "live";
export type CloseReason = "manual" | "gutter" | "bell" | "liquidated";

export interface Position {
  good: Good;
  side: Side;
  collateralUsdc: number;
  leverage: number;
  size: number;            // in units of the good
  entryPrice: number;
  markPrice: number;
  liqPrice: number;
  unrealizedPnl: number;   // USDC
  stopPrice: number | null;
  takeProfitPrice: number | null;
  openedAt: number;        // ms
}

export interface EngineState {
  mode: Mode;
  ready: boolean;          // prices flowing, wallet connected if live
  busy: string | null;     // e.g. "Waiting for wallet", null when idle
  walletUsdc: number;      // coins at home
  marketUsdc: number;      // coins deposited and free to load
  position: Position | null;
  lastClose: { reason: CloseReason; realizedPnl: number; at: number } | null;
  error: string | null;    // plain-language message for the HUD
}

export interface OpenParams {
  good: Good;
  side: Side;
  collateralUsdc: number;
  leverage: number;
}

export interface TradingEngine {
  getState(): EngineState;
  subscribe(listener: (s: EngineState) => void): () => void;
  loadCoins(usdc: number): Promise<void>;      // deposit; first-time setup in live
  takeCoinsHome(usdc: number): Promise<void>;  // withdraw
  open(params: OpenParams): Promise<void>;
  setGutter(price: number | null): Promise<void>;
  setBell(price: number | null): Promise<void>;
  close(): Promise<void>;
  dispose(): void;
}

export interface PriceTick { good: Good; mark: number; change60s: number; at: number }

export interface PriceFeed {
  subscribe(good: Good, listener: (t: PriceTick) => void): () => void;
  getCandles(good: Good, minutes: number): Promise<{ time: number; close: number }[]>;
  getMaxLeverage(good: Good): Promise<number>;
}
```

**Contract rules**

- Every method rejects with a plain-language error and also sets `state.error`. The HUD shows it. No silent failures.
- `open` rejects if a position is already open, if `collateralUsdc` exceeds `marketUsdc`, or if `leverage` exceeds the market maximum.
- State is emitted at least once per second while a position is open.
- Switching mode is blocked while a position is open.

## Paper engine

The paper engine is an in-memory simulator on live Phoenix prices. It exists for development, for the demo, and for players without funds.

| Rule | Value |
| --- | --- |
| Starting balance | 1,000 paper USDC in `walletUsdc`, 0 in `marketUsdc` |
| Load coins, take coins home | Instant transfer between the two balances |
| Fill price | Current mark price at the moment of `open` or `close` |
| Fees, funding, slippage | None in v1 |
| Maintenance margin `m` | 0.01 |
| Liquidation price, long | `entry * (1 - 1/leverage + m)` |
| Liquidation price, short | `entry * (1 + 1/leverage - m)` |
| Tick | Every price tick: update mark and PnL, then check bell, gutter, liquidation in that order |
| Bell or gutter hit | Close at the trigger price, return `collateral + pnl` to `marketUsdc` |
| Liquidated | Collateral is lost, position removed, `lastClose.reason = liquidated` |
| Persistence | Balance and open position saved to `localStorage`, wrapped in try/catch |
| Reset | A Reset paper coins button restores 1,000 |

**Worked example for the unit tests**

- Open long SOL, 100 USDC, 20x, entry 200.00.
- `notional` = 2,000. `size` = 10 SOL.
- `liqPrice` = 200 \* (1 - 0.05 + 0.01) = 192.00.
- Mark 196.00: `pnl` = -40, `flood` = 4 / 8 = 0.50, clouds gather.
- Mark 194.00: `pnl` = -60, `flood` = 0.75, rain and rising water.
- Mark 192.00: liquidated.
- Gutter at `f = 0.50`: `stopPrice` = 200 \* (1 - 0.5/20) = 195.00.
- Bell at `g = 0.50`: `takeProfitPrice` = 200 \* (1 + 0.5/20) = 205.00.

At 1x a long cannot be liquidated in practice, so the flood never comes. That is correct and worth showing in the demo.

## Live engine

The live engine wraps the Phoenix Rise SDK. The player's wallet signs every transaction, and Phoenix holds the collateral in an account only that wallet controls.

**Before writing any live code, Claude Code must read**

- The docs index at [docs.phoenix.trade/llms.txt](https://docs.phoenix.trade/llms.txt), then the pages on Rise, Trader Onboarding, Collateral, Orders, and Margin.
- The TypeScript examples in [Ellipsis-Labs/rise-public](https://github.com/Ellipsis-Labs/rise-public), especially the client, trader state store, market order, and builder onboarding examples.

Method names below are taken from those docs. Exact signatures must come from the installed package, not from memory.

**How each interface method maps to Phoenix**

| Interface | Phoenix side | Notes |
| --- | --- | --- |
| Client | `createPhoenixClient({ apiUrl, rpcUrl, ws })` | One client per session |
| Prices, candles, max leverage | Public REST and WebSocket market data | No auth, no key |
| `getState` | Trader state snapshot and trader state store | Collateral, positions, orders, triggers |
| First-time setup | Builder-driven registration: `buildRegisterIxs` then `sendRegisterIxs` | No referral code. Creates the default cross-margin account |
| `loadCoins` | SDK deposit helper | Amounts in native units, 1 USDC = 1,000,000 |
| `takeCoinsHome` | SDK withdrawal helper | Several steps per the Collateral docs. Bundle into one approval if it fits |
| `open` | `orderPackets.buildMarketOrderPacket` then `ixs.placeMarketOrder` | Size = collateral \* leverage / mark |
| `setGutter`, `setBell` | Phoenix conditional (trigger) orders | See fallback below |
| `close` | Market order, opposite side, full size, reduce-only if supported | Then cancel any conditional orders |
| Liquidation | Position disappears from trader state without a close from us | Emit `lastClose.reason = liquidated` |

**Rules**

- **Detect setup need.** On wallet connect, read trader state. If no trader account exists, `loadCoins` runs registration first.
- **Liquidation price.** Use the value Phoenix reports for the position. If the SDK only gives account-level margin, derive `flood` from margin used against maintenance margin. One position at a time makes the two equivalent.
- **Confirmations.** Set `busy` while waiting on the wallet and on confirmation. Only change the scene after the transaction confirms.
- **Errors.** Wallet rejection, insufficient SOL for fees, insufficient USDC, order below market minimum, and RPC timeout each get their own plain-language message.
- **No auth session in v1.** Public reads and wallet-signed transactions need none. Add the Phoenix login flow only if the spike shows registration requires it.

**Gutter and bell fallback.** If conditional orders cannot be placed from the SDK in the time available, the game watches the price in the browser and sends a close when the line is crossed. This only works while the tab is open, and it needs a wallet approval at that moment. The HUD must say so in plain words. On-exchange conditional orders are strongly preferred.

## Scene and UI

One isometric farm scene fills the screen, with a thin HUD on top and one side panel for decisions.

**Scene layout**

- **Home** (bottom left): the player's hut and vault. Workers start and end here.
- **Farms** (top and centre): three plots side by side, a maize field (SOL), a cattle pen (BTC), and a tree lot (ETH). Each shows a live price tag and has a marked pile spot in front of it.
- **Sales desk** (centre front): one desk shared by all three farms, with the cash stack on it and the bell beside it. Buyers queue on its left.
- **Carry path**: a short path from each pile spot to the desk. Carriers walk it in a loop.
- **Flood edge** (top right): where thunderclouds gather, rain starts, and water rises toward the active farm.
- **Watchtower** (top left): clickable, opens the chart.

**Sprites needed**

| Sprite | States |
| --- | --- |
| Worker | Idle, walking, harvesting maize, slaughtering, cutting a tree, carrying produce |
| Maize field | Idle, being harvested, regrowing, flooding, washed away |
| Cattle pen | Idle, in use, restocking, flooding, washed away |
| Tree lot | Idle, being cut, regrowing, flooding, washed away |
| Produce pile | Maize cobs, meat cuts, and logs, each in three sizes, plus empty crates with IOU tags |
| Sales desk | Empty, with produce, washed away |
| Buyer NPC | Walking in, queuing happy, queuing angry with IOU, walking out |
| Cash stack | Empty to tall in five steps, plus a number label |
| Storm | Thunderclouds, rain, rising flood water |
| Gutter | A dug channel around the active farm, with water draining through it when triggered |
| Bell | Hanging by the desk, ringing |

**HUD (always visible)**

- Top left: Paper/Live switch with a clear colour difference. Live is never ambiguous.
- Top centre: coins at home, coins at market.
- Top right: wallet button.
- Bottom centre while a position is open: farm, side, crew size, entry, mark, profit or loss in USDC, distance to flood in percent. Buttons: Gutter, Bell, Pack up.

**Panels**

| Panel | Contents |
| --- | --- |
| Trip panel | Farm, produce or IOU pre-orders, coins slider, crew size, then a summary: position size, flood takes the farm at price X, coins at risk. One button: Start harvest |
| Load coins dialog | Amount, Load, Take home. Explains first-time setup in one sentence in Live |
| Gutter and Bell | Three presets each, shown as coins and as price |
| Watchtower | Line chart, last 60 minutes, lines for entry, gutter, bell, flood |
| Summary | Shown on every ending: reason, coins in, coins out, profit or loss |
| Live warning | Shown once when switching to Live: real USDC, real leverage, the farm can be washed away |

**What Claude Design delivers**

1. The farm scene composition at 1440 x 900, with the sprite list above placed.
2. HUD and all six panels, in one visual style.
3. A sprite sheet or individual PNGs with transparent backgrounds, named to match the table.

**Tone.** Warm, readable, slightly cartoon. The real USDC number is always the largest text near the cash stack, so a loss is never only a picture. The art is original: the reference recording guides the work loop only, not the characters or the style.

## Build steps

Sixteen steps built the first version with a market-stall scene, and six more (17 to 22) rework the scene into farms. One step at a time. Each step gets its own prompt from Claude in chat, and nothing moves on until its check passes.

**Day 1, 3 December: paper trade plays out on screen**

| # | Step | Owner | Done when |
| --- | --- | --- | --- |
| 1 | Create repo, scaffold Next.js + TypeScript + Tailwind, add `SPEC.md`, push to GitHub | Claude Code, Oghenekparobor | `localhost:3000` shows a blank page, repo is on GitHub |
| 2 | Spike A: price feed. A `/spike` page prints live SOL, BTC, ETH mark prices from Phoenix | Claude Code | Three prices tick on screen for one minute |
| 3 | Spike B: live path. On `/spike`, with the fresh wallet: Connect, Register, Deposit 5 USDC, Open smallest SOL long, Close, Withdraw. One button each, each printing its transaction signature | Claude Code, Oghenekparobor | Six confirmed transactions, or a precise error to act on |
| 4 | Decision gate: review Spike B results, settle the open questions in the Risks section | Claude in chat | Written go, or a switch of plan |
| 5 | `types.ts`, `math.ts`, `priceFeed.ts` with unit tests using the worked example | Claude Code | Tests pass |
| 6 | `paperEngine.ts` and `/debug` page with buttons and raw numbers | Claude Code | Open, gutter, bell, close, and liquidation all show correct numbers |
| 7 | Scene and HUD design | Claude Design | Scene mock, panels, and sprite files delivered |
| 8 | `MarketScene`: static market, three stalls with price tags, trader walk, load size sprites | Claude Code | Clicking a stall and Send trader walks the avatar to it |
| 9 | Trip panel, store wiring, crowd and chest bound to engine state | Claude Code | A paper trade shows crowd and chest moving with price |
| 10 | Flood stages and wash-away, Summary panel | Claude Code | A 20x paper trade can be watched from first clouds to washed-away stall |

**Day 2, 4 December: live trade, deployed**

| # | Step | Owner | Done when |
| --- | --- | --- | --- |
| 11 | Gutter and bell: presets, sprites, endings | Claude Code | Both endings play correctly in Paper |
| 12 | `phoenixEngine.ts` from the spike code, behind the interface | Claude Code | `/debug` runs the same buttons in Live with real transactions |
| 13 | Mode switch, wallet button, Load coins dialog with silent setup, Live warning, error messages | Claude Code | A fresh wallet goes from connect to open trade inside the game |
| 14 | Watchtower chart | Claude Code | Chart shows price with entry, gutter, bell, and flood lines |
| 15 | Deploy to Vercel, restrict the Helius key, run one full live trade on the public link | Oghenekparobor, Claude Code | Public URL works in a clean browser profile |
| 16 | README, demo video, submission | Oghenekparobor, Claude in chat | Submitted on the hackathon site |

**Day 3, 3 December: farm rework**

Oghenekparobor reports steps 1 to 16 as built on 3 December, with the original stall scene. Steps 17 to 22 change the scene only. The engines, the maths, and the Phoenix code are not touched.

| # | Step | Owner | Done when |
| --- | --- | --- | --- |
| 17 | Rename in code to match this spec: `fire` to `flood`, `setFirebreak` to `setGutter`, close reason `"firebreak"` to `"gutter"`. Skip if the code already uses the new names | Claude Code | Tests pass and the app runs as before |
| 18 | Farm scene design: three farms, sales desk, workers, produce piles, cash stack, storm | Claude Design | Scene mock and sprite files delivered |
| 19 | Scene swap: three farms with price tags, one sales desk, cash stack replaces the coin chest, flood and gutter target the active farm | Claude Code | A paper trade shows buyer queue, cash stack, and flood on the new scene |
| 20 | Harvest crew and produce pile: crew size from leverage, a work action per farm, pile appears on fill, IOU crates for shorts | Claude Code | Opening at 1x, 5x, and 20x shows 1, 2, and 3 workers and a pile |
| 21 | Carriers loop between pile and desk while a position is open. All workers walk home on close | Claude Code | Carriers start on open and stop on every ending |
| 22 | Produce respawn, panel and HUD wording (farm, crew size, Start harvest), redeploy | Claude Code, Oghenekparobor | Public URL shows the farm scene in Paper and Live |

- Movement is a simple slide with a small bob, not a full walk cycle. This saves most of the art time.
- Cut from the bottom if time runs short: respawn first (step 22), then carriers (step 21). Step 19 alone is a complete demo.

**Rules while building**

- Oghenekparobor pastes each prompt into Claude Code, runs what it asks, and reports results or errors word for word.
- A pasted error gets a full fix prompt back, not an explanation.
- Step 7 runs in parallel with steps 5 and 6, because design does not depend on code.
- Commit after every passed step, so any step can be rolled back.

## Risks, cut lines and open questions

The live Phoenix path is the main risk, which is why it is tested in step 3 before any game code exists.

**Open questions that Spike B answers**

- [ ] Can the player's own wallet be the fee payer for builder-driven registration, with no server of ours? If not, a single small Vercel serverless function holding a fee-payer key is the fix.
- [ ] Does registration or deposit need a Phoenix login session? If yes, add the sign-a-message login once per session.
- [ ] How many wallet approvals do deposit and withdraw take? If more than one each, bundle or explain it in the dialog.
- [ ] Can conditional (trigger) orders be placed from the SDK for gutter and bell? If not, use the in-browser fallback and label it.
- [ ] Does trader state report a liquidation price per position, or only account margin?
- [ ] What are the minimum order size and maximum leverage for SOL, BTC, and ETH?
- [ ] Is Phoenix trading available from the regions Oghenekparobor and the judges are in?

**Risks**

| Risk | Effect | Response |
| --- | --- | --- |
| Spike B fails outright | No live trading on Phoenix | Switch the live engine to Pacifica, which has a testnet that mirrors production. Decide at step 4, no later |
| Art takes too long | Scene looks unfinished | One design pass only. Fall back to the free tile pack with simple shapes for missing sprites |
| Wallet popups feel un-gamelike | Weaker demo | Accept for v1. Embedded wallets are the post-deadline fix |
| Real money shown as a cartoon | A loss can feel like play | USDC numbers always visible, Live warning on switch, Paper is the default |
| Deadline mismatch | Reports differ between 8 and 15 December | Build to 8 December, 21:00 UTC |

**Cut lines**

- **End of step 4:** if the live path is not proven, change exchange or go paper-first. Do not carry the doubt into day 2.
- **Day 2, midday:** if step 12 is not passing, drop the watchtower (step 14) and give the time to live.
- **Day 2, 16:00:** if a live trade still does not run inside the game, deploy Paper mode with Live marked as coming, and finish Live on the buffer days.
- **Any time:** conditional orders are the first thing to downgrade to the fallback. The flood, cash stack, and buyer queue are never cut.

## Submission checklist

Submit by 15:00 UTC on 8 December, six hours before the reported close.

- [ ] Public GitHub repo, with commit history showing the work was done during the hackathon.
- [ ] Public URL on Vercel, opening in Paper mode with no wallet needed.
- [ ] One full live trade recorded on the public URL: connect, load coins, open, gutter or bell, close.
- [ ] Demo video. Suggested order: the one-line pitch, the harvest loop on a paper trade, a 20x paper trade washed away, a live trade with a real wallet, the watchtower. Check the submission form for the length limit.
- [ ] README: what it is, how to play, the mapping table, how Phoenix is used, what is next.
- [ ] Helius key restricted to the Vercel domain.
- [ ] Final name and a one-sentence description.
- [ ] Confirm the exact deadline on the hackathon dashboard on the day.

## Sources

- [Solana hackathons: Perps and Prediction Markets](https://hackathons.solana.com/)
- [Crypto Briefing: hackathon dates and deadline](https://cryptobriefing.com/solana-hackathon-perps-prediction-markets/)
- [Phoenix docs: Rise SDK](https://docs.phoenix.trade/sdk/rise)
- [Phoenix docs: Trader Onboarding](https://docs.phoenix.trade/sdk/register.md)
- [Phoenix docs: Collateral](https://docs.phoenix.trade/sdk/collateral)
- [Phoenix docs: Auth](https://docs.phoenix.trade/sdk/auth.md)
- [Rise SDK repository and TypeScript examples](https://github.com/Ellipsis-Labs/rise-public)
- [QuickNode guide: Phoenix public market data API](https://www.quicknode.com/guides/solana-development/3rd-party-integrations/build-a-real-time-perps-dashboard-with-phoenix-api)
