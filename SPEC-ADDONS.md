# Bazaar add-ons spec: rent, toll, bandits, sandbags

Dec 3, 2026 · @Oghenekparobor

## Summary

This spec adds four game events to Bazaar that show the real costs of a perp trade and one real defence. It extends the main spec, [Bazaar: implementation spec](https://claude.ai/artifact/FPsr3nM5x63A7jEyFDEq3q), and does not replace any of it.

| On screen | Job | Trigger |
| --- | --- | --- |
| Rent collector visits the sales desk | Funding | Funding accrued on the open position since his last visit |
| Toll gate on the road | Trading fee | Fee charged on every open and close fill |
| Bandits just past the gate | Slippage | Gap between the price quoted in the panel and the price filled |
| Sandbags around the active farm | Added margin | Player adds USDC to the open position |

**How the two documents fit**

- **Main spec owns:** scope, player flow, the farm scene, the base game mapping, architecture, the `TradingEngine` contract, the Paper and Live engines, and build steps 1 to 22.
- **This spec owns:** the four events above, the formulas and types they add, and build steps 23 to 28.
- **In the repo:** the main spec is `SPEC.md`. Save this one beside it as `SPEC-ADDONS.md`.
- **If the two disagree:** this spec wins for the four events, the main spec wins for everything else.

**What this changes in the main spec**

1. **Cash stack shows net money.** Main spec: cash stack = `unrealizedPnl`. Now: cash stack = `netPnl = unrealizedPnl - feesPaid - fundingPaid`. Right after opening, the stack is slightly negative by the toll.
2. **Paper engine is no longer free of costs.** Main spec: "Fees, funding, slippage: none in v1". Now all three are simulated from live Phoenix data.
3. **Liquidation price depends on margin, not only on leverage.** The Paper formulas are generalised so sandbags, fees, and funding move the flood. With none of them, results match the main spec exactly.
4. **The trade-start wait happens at the toll gate.** The crew stops at the gate while the wallet approval confirms, instead of walking straight to the farm.
5. **Three items leave the main spec's cut list:** rent collector, gate toll and bandits, sandbags.

## Context from the main spec

These are the main-spec terms this document relies on. Full definitions live in the main spec sections named in the last column.

| Term | Meaning | Main spec section |
| --- | --- | --- |
| Farm | A market: SOL gold mine, BTC tree lot (lumber), ETH cattle pen (meat) | Scope |
| Crew of 1, 2, or 3 workers | Leverage of 1x, 5x, or 20x | Game mapping |
| Sales desk and cash stack | Where the money number is shown | Scene and UI |
| Flood | Liquidation risk from 0 to 1. Clouds at 0.5, rain at 0.75, washed away at 1 | Game mapping |
| Gutter, bell | Stop loss, take profit | Game mapping |
| `TradingEngine`, `Position`, `EngineState`, `PriceFeed` | The one contract both engines implement | Trading interface |
| Paper engine | Simulator on live Phoenix prices, maintenance margin `m = 0.01` | Paper engine |
| Live engine | Phoenix Rise SDK, player's wallet signs everything | Live engine |
| `marketUsdc`, `walletUsdc` | Coins deposited and free to load, coins at home | Trading interface |

**Rules carried over unchanged**

- Nothing that carries meaning happens unless a number from the position or the price feed causes it. No random events.
- One open position at a time.
- `math.ts` and `mapping.ts` stay pure functions with unit tests. The scene never does maths.
- The scene and HUD read the store only, never an engine directly.
- The real USDC number is always visible next to any picture of a gain or loss.

## Gate toll (fees)

The toll gate shows the trading fee, charged once when a trade opens and once when it closes.

- **Where:** a toll gate on the road between home and the farms. Every crew passes it going out and coming home.
- **Waiting place:** the crew stops at the gate while the wallet approval and confirmation are pending (`state.busy` is set). This replaces any generic loading state.
- **On fill confirmed:** a worker drops coins at the gate and a label floats up, for example `-0.42 toll`. Then the crew walks on to the farm, or home.
- **On wallet rejection or failure:** the crew turns around and walks home. No toll, no label.
- **Amount, Live:** the fee Phoenix reports for the fill. If the fill data carries no fee, use `notional * takerFeeRate` from Phoenix exchange data and set `isEstimate = true` on the receipt.
- **Amount, Paper:** `notional * takerFeeRate`, using the same Phoenix rate. If the rate cannot be read, use the constant `PAPER_TAKER_FEE = 0.0005` and say so in a code comment.
- **Charged on:** open, manual close, bell, and gutter. A liquidation shows no toll beat, because the summary already shows everything lost.
- **Estimates:** a label built from an estimate carries a `~` prefix, for example `~-0.42 toll`.

## Bandits (slippage)

Bandits show slippage: the gap between the price the player was quoted and the price the order filled at.

- **Where:** on the road just past the gate, straight after the toll beat.
- **Rule:** bandits only ever appear at a fill. Never during a trade, never at random.
- **Expected price:** the mark price shown in the panel at the moment the player clicked Start harvest or Pack up.
- **Amount:** `slippageUsdc = max(0, adverseMove) * size`, where `adverseMove` is `fillPrice - expectedPrice` for a buy and `expectedPrice - fillPrice` for a sell.
- **Better fill than quoted:** no bandits, no label. Price improvement is not drawn in this version.

| Slippage, in basis points of expected price | Bandits | Label |
| --- | --- | --- |
| Under 1 | None, the road is clear | None |
| 1 to 5 | 1 | `-0.08 bandits` |
| 5 to 20 | 2 | Same format |
| Over 20 | 3 | Same format |

- **Not double counted:** slippage is already inside the profit number, because profit is measured from the fill price. The bandit label explains a cost. It never subtracts a second time.
- **Live:** `fillPrice` comes from the fill, or from the position's entry price in trader state.
- **Paper:** `fillPrice` comes from walking the live Phoenix order book for the order size (`estimateFill`). If the book cannot be read, fill at mark and no bandits appear.
- **What it teaches:** a 3-worker crew carries a bigger order, so it meets more bandits. That is how slippage works on a real order book.
- **Gutter and bell closes in Paper:** these fill at the trigger price, so they show a toll but no bandits.

## Rent collector (funding)

The rent collector shows funding: the running payment between longs and shorts for holding a perp position.

- **Who:** an NPC with a ledger who walks from the road to the sales desk while a position is open.
- **When:** every `RENT_VISIT_SEC = 300` seconds after the fill, and once more at close if anything has accrued since his last visit.
- **What he does:** takes coins from the cash stack when the player pays funding, or drops coins on it when the player receives funding. Label: `-0.03 rent` or `+0.03 rebate`.
- **Amount:** funding accrued since his last visit.
- **Sign:** when the funding rate is positive, longs pay and shorts receive. When negative, the reverse.
- **Live:** read the position's funding from Phoenix and show the change since the last visit. If Phoenix only exposes the rate, compute it with the formula below and set `isEstimate = true`.
- **Paper:** always computed from the live Phoenix funding rate with the formula below, then subtracted from the position's margin.
- **HUD line while a position is open:** `Rent: paying 0.36 per hour, next visit 3:20`, or `Rebate: earning 0.36 per hour, next visit 3:20`.
- **Small amounts:** values under 0.01 USDC show four decimals. A visit with an amount under 0.0001 still happens, and the label reads `0.00 rent`.
- **Why five minutes:** real funding periods are too long for anyone to see in a demo. Collecting what has accrued so far is honest and visible.
- **Tab closed or asleep:** on return, one visit collects everything accrued while away. Visits are not replayed one by one.

## Sandbags (add margin)

Sandbags let the player add coins to an open position, which moves the liquidation price away and lowers the flood.

- **Control:** a Sandbags button next to Gutter and Bell, with three presets: add 25%, 50%, or 100% of the coins first loaded. Each shows the coins it costs and the new price where the flood takes the farm.
- **Cap:** each preset is capped at the coins available. A preset that would add nothing is disabled.
- **Effect:** liquidation price moves away, so `flood` drops. Entry price, size, gutter price, and bell price do not change.
- **Visual:** workers carry sandbags from home and stack a ring around the active farm, and the water level falls to the new `flood` value. One ring per add, up to three rings. Further adds still work but draw no new ring.
- **Paper:** coins move from `marketUsdc` into the position's margin (`sandbagsUsdc`).
- **Live:** depends on how the Phoenix account holds margin, which build step 23 confirms before any code.

| Phoenix margin type | What sandbags do in Live | Coins come from | Approvals |
| --- | --- | --- | --- |
| Shared (cross) account, the default for new traders | A new deposit into the trading account | `walletUsdc` | 1 |
| Isolated position | A transfer into that position's margin | `marketUsdc` | 1 |

- **Shared-account note:** on a shared account, every coin already deposited backs the position. Coins sitting in `marketUsdc` are already protecting the farm, so only a new deposit from the wallet adds protection. The Sandbags panel must say this in one line in Live.
- **Blocked when:** no position is open, the amount exceeds the coins available, or another action is pending.
- **After a gutter is set:** the gutter stays at its price. The player can move it separately.

## Formulas and worked example

These formulas go in `math.ts`. With no sandbags, fees, or funding, the liquidation prices equal the main spec's.

```
notional      = size * entry
margin        = collateralUsdc + sandbagsUsdc - feesPaid - fundingPaid
liq (long)    = entry * (1 + m) - margin / size
liq (short)   = entry * (1 - m) + margin / size
netPnl        = unrealizedPnl - feesPaid - fundingPaid
fee           = notional * takerFeeRate
funding       = notional * fundingRate * elapsedSec / intervalSec   (positive rate: longs pay)
slippageBps   = adverseMove / expectedPrice * 10000
slippageUsdc  = max(0, adverseMove) * size
rentPerHour   = notional * fundingRate * 3600 / intervalSec
```

- `m` is the Paper maintenance margin, 0.01.
- `fundingRate` and `intervalSec` come from Phoenix: the rate that applies per funding period, and the length of that period in seconds.
- The Paper engine uses the liquidation formulas directly. The Live engine reads the liquidation price from Phoenix and never computes it.
- `flood` keeps its main-spec formula and simply uses the new `liqPrice`.

**Worked example for the unit tests.** Long SOL, 100 USDC, 20x, entry 200.00, size 10, `m = 0.01`.

| Case | Inputs | Expected |
| --- | --- | --- |
| Base liquidation | No sandbags, fees and funding zero | liq = 202 - 100/10 = 192.00 |
| Base flood | Mark 196.00 | flood = 4/8 = 0.50 |
| Sandbags | Add 50 USDC | liq = 202 - 150/10 = 187.00 |
| Flood after sandbags | Mark 196.00 | flood = 4/13 = 0.3077, clouds clear |
| Toll | `takerFeeRate = 0.0005` | fee = 2,000 \* 0.0005 = 1.00 |
| Liquidation after toll | `feesPaid = 1.00`, no sandbags | liq = 202 - 99/10 = 192.10 |
| Rent, one visit | Rate 0.0001 per 3,600 s, 300 s elapsed | funding = 2,000 \* 0.0001 \* 300/3600 = 0.0167 |
| Rent per hour | Same rate | 0.20 |
| Rebate | Same rate, short instead of long | funding = -0.0167 |
| Bandits | Buy, expected 200.00, filled 200.06 | 3 bps, 1 bandit, slippageUsdc = 0.60 |
| No bandits | Buy, expected 200.00, filled 199.98 | slippageUsdc = 0, none |
| Net | `unrealizedPnl = -40`, `feesPaid = 1.00`, `fundingPaid = 0.0167` | netPnl = -41.0167 |
| Short liquidation | Short, same size and entry, margin 100 | liq = 198 + 10 = 208.00 |

## Interface additions

Everything here is added to the contract in the main spec's Trading interface section. Nothing existing is removed or renamed.

```ts
// added to Position
sandbagsUsdc: number;    // total added since open
feesPaid: number;        // USDC, fees charged so far on this position
fundingPaid: number;     // USDC, positive = paid, negative = received
netPnl: number;          // unrealizedPnl - feesPaid - fundingPaid

export interface FillReceipt {
  kind: "open" | "close";
  expectedPrice: number;
  fillPrice: number;
  size: number;
  feeUsdc: number;
  slippageUsdc: number;
  slippageBps: number;
  isEstimate: boolean;   // true when the fee was computed, not reported
  at: number;            // ms
}

export interface RentVisit {
  amountUsdc: number;    // positive = paid, negative = received
  at: number;            // ms
}

// added to EngineState
lastFill: FillReceipt | null;
rent: {
  perHourUsdc: number;   // positive = paying
  nextVisitAt: number;   // ms
  lastVisit: RentVisit | null;
  isEstimate: boolean;
} | null;                // null when no position is open

// added to lastClose
feesPaid: number;
fundingPaid: number;
slippageUsdc: number;    // open plus close

// added to TradingEngine
addSandbags(usdc: number): Promise<void>;

// added to OpenParams, and passed to close()
expectedPrice: number;   // mark shown to the player at click time

// added to PriceFeed
getFunding(good: Good): Promise<{ rate: number; intervalSec: number }>;
getTakerFeeRate(good: Good): Promise<number | null>;
estimateFill(good: Good, side: Side, size: number): Promise<number | null>;
```

**Contract rules**

- `lastFill` is set on every open and close fill, and the scene plays the gate beat once per new receipt, keyed on `at`.
- `rent.lastVisit` changes once per visit, and the scene plays the collector once per new visit, keyed on `at`.
- `addSandbags` rejects with a plain-language error when blocked, and sets `state.error`, the same as every other method.
- `close()` signature becomes `close(expectedPrice: number)`. Gutter, bell, and liquidation closes that the engine triggers itself use the trigger price as `expectedPrice`.
- Saved Paper state from before this change loads with the new fields defaulted to zero.

## HUD, Summary panel, and sprites

The HUD gains one line and one button, the Summary gains a cost breakdown, and the scene gains four sprites.

**HUD, while a position is open**

- The profit figure by the cash stack becomes `netPnl`. A small second line shows `price +3.20, costs -1.02`.
- New rent line under it, as described in the Rent collector section.
- New Sandbags button beside Gutter and Bell.
- The `Distance to flood` figure updates after sandbags.

**Summary panel, on every ending**

| Line | Source |
| --- | --- |
| Price profit or loss | Realized PnL from prices |
| Gate tolls | `feesPaid`, open plus close |
| Rent paid or rebate earned | `fundingPaid` |
| Lost to bandits | `slippageUsdc`, with the note "already included in the price result" |
| Net result | Price result minus tolls minus rent |

**Trip panel, before opening**

- One new line: `Toll to enter: about 1.00`, from `notional * takerFeeRate`.
- One new line: `Rent: about 0.20 per hour` or `Rebate: about 0.20 per hour`, from the current funding rate.

**Sprites to add to the design request**

| Sprite | States |
| --- | --- |
| Toll gate | Closed with crew waiting, open, coins dropping |
| Bandit | Hiding, snatching, running off. One sprite, shown 1 to 3 times |
| Rent collector | Walking, taking coins, dropping coins |
| Sandbags | Carried by a worker, ring 1, ring 2, ring 3 |

Movement follows the main spec: a simple slide with a small bob, no full walk cycles.

## Build steps

Six steps, numbered 23 to 28 to continue from the main spec's steps 1 to 22. One step at a time, each with its own prompt from Claude in chat.

| # | Step | Owner | Done when |
| --- | --- | --- | --- |
| 23 | Phoenix facts, no code changed. Report: how funding works (rate, period, where a position's funding is exposed), where fill fees and the taker fee rate come from, whether the order book is public, the account's margin type, and how margin is added to an open position | Claude Code | A short written report that answers every open question below |
| 24 | Engine and maths: new types, formulas in `math.ts`, and fee, funding accrual, `estimateFill`, and `addSandbags` in the Paper engine, with unit tests from the worked example | Claude Code | Tests pass, and `/debug` shows fees, rent visits, and sandbags as numbers |
| 25 | Live engine: fill receipts, funding, and `addSandbags` on Phoenix | Claude Code, Oghenekparobor | One small live trade shows a real toll, and a live sandbag add moves the liquidation price |
| 26 | Scene: toll gate, wait-at-gate, toll label, bandits | Claude Code | Open and close both play the gate beat, and the bandit count follows the table |
| 27 | Scene and HUD: rent collector, rent line, Sandbags button and rings, flood receding | Claude Code | A paper trade shows a visit within five minutes, and sandbags clear the clouds |
| 28 | Summary block, net cash stack, Trip panel lines, redeploy | Claude Code, Oghenekparobor | The public URL shows the cost breakdown on every ending |

**Order and dependencies**

- Steps 23 to 25 touch engines only. They can start now, whatever state the scene is in.
- Steps 26 and 27 draw on the farm scene, so they come after main-spec step 19 (scene swap).
- The four new sprites are added to main-spec step 18 (farm scene design). Until they arrive, use simple coloured shapes with a text label.
- Commit after every passed step.

## Open questions and cut order

Step 23 answers these before any add-on code is written.

- [ ] Does Phoenix funding accrue continuously or settle at fixed periods, and what is the period?
- [ ] Where is the current funding rate exposed, and where is a position's accumulated funding exposed?
- [ ] Does a fill, or trader state, report the fee actually charged? If not, where is the taker fee rate?
- [ ] Is the order book readable from the public API without auth, for `estimateFill`?
- [ ] Is the player's account shared (cross) margin or isolated, as the game currently registers it?
- [ ] On that margin type, which call adds margin to an open position, and how many approvals does it take?
- [ ] Can a deposit be made while a position is open?

**Cut order if time runs short**

1. Paper order-book slippage. Bandits then appear in Live only.
2. Rent collector animation. Keep the HUD rent line and the Summary line.
3. Sandbag rings. Keep the button and the flood receding.
4. Trip panel toll and rent lines.

The toll gate, the net cash stack, and the Summary cost breakdown are never cut. They are what makes the costs honest.

**Risks**

| Risk | Effect | Response |
| --- | --- | --- |
| Phoenix exposes only the funding rate, not per-position funding | Live rent is an estimate | Compute it, set `isEstimate`, show the `~` prefix |
| Fill fee is not reported | Live toll is an estimate | Same response |
| Shared margin makes sandbags a wallet deposit | One more approval, and coins in `marketUsdc` cannot be used as sandbags | Explain in one line in the Sandbags panel |
| Net cash stack confuses a first-time player | Stack is red straight after opening | The second HUD line splits price and costs |

## Sources

- [Bazaar: implementation spec](https://claude.ai/artifact/FPsr3nM5x63A7jEyFDEq3q) (main spec)
- [Phoenix docs index](https://docs.phoenix.trade/llms.txt)
- [Phoenix docs: Collateral](https://docs.phoenix.trade/sdk/collateral)
- [Phoenix docs: Trader Onboarding](https://docs.phoenix.trade/sdk/register.md)
- [Rise SDK repository and TypeScript examples](https://github.com/Ellipsis-Labs/rise-public)
- [QuickNode guide: Phoenix public market data, including funding and order book](https://www.quicknode.com/guides/solana-development/3rd-party-integrations/build-a-real-time-perps-dashboard-with-phoenix-api)

## Step 23 report: Phoenix facts (3 Dec 2026)

Checked against `@ellipsis-labs/rise` 0.11.1 and unauthenticated GETs to `https://perp-api.phoenix.trade`.

| Question | Answer |
| --- | --- |
| Funding period | Settles hourly. `/v1/view/exchange/market/{sym}` reports `fundingIntervalSeconds: 3600` (rate quoted over `fundingPeriodSeconds: 28800`, each hour pays 1/8). Mark above index: longs pay. |
| Current rate | `GET /v1/market/{sym}/stats/latest` → `current_funding_rate`, in **percent per hour** (also `currentFundingRate` on the WS `marketStatsV2`). The game uses `rate = pct / 100`, `intervalSec = 3600`. |
| Per-position funding | Position rows carry `unsettledFundingQuoteLots` / `accumulatedFundingQuoteLots`; units and sign not verified, so Live rent is computed from the rate and marked as an estimate (`~`). |
| Fee charged | Reported per fill: `trades().getTraderTradesHistory` rows have `fees` (USD). Taker rate in the market JSON: `takerFee: 0.00035` (3.5 bps) for SOL, BTC and ETH. |
| Order book | Public: `GET /v1/view/orderbook/{sym}` → `{bids, asks: [[priceUsd, sizeUnits]…], mid}`, best first. Used by `estimateFill`. |
| Margin type | Cross: register and every order use subaccount 0. |
| Adding margin | A plain deposit (`buildDepositIxs`) backs the position on cross margin: 1 approval. Coins already at market already protect the farm, so Live sandbags come from coins at home. |
| Deposit while open | Allowed (USDC deposit cooldown 0 slots). Not yet tried on chain. |
| Max leverage | SOL 25x, BTC 40x, ETH 25x: ×20 is allowed on all three. |
| Fill price | Opening fill from the trade history (`baseLotsBefore === "0"`); falls back to the snapshot entry price with the fee estimated from the taker rate. |

Design note (Market Day v10–v11): bandits are drawn as **bees** from a forest beehive, the take-profit is a **shield** over the storefront (still `bell` in code), and goblins from a camp collect the toll at the gate.
