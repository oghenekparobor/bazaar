# Bazaar revenue spec: the builder fee

Dec 3, 2026 · @Oghenekparobor

## Summary

Bazaar earns a builder fee of 2 basis points (0.02%) on every Live fill it routes to Phoenix. Phoenix collects it from the trader alongside its own fee and pays it to a wallet Bazaar registers. The player sees it as part of the troll's toll, always as its own line.

| Question | Answer |
| --- | --- |
| What is charged | 2 basis points of position size, on each fill |
| Who pays | The player, on top of Phoenix's own fee |
| Who collects | Phoenix, through its Flight builder programme |
| Where it goes | A Phoenix trading account tied to the Bazaar builder wallet |
| When it arrives | In the same transaction for market orders, the next day for stops, take profits, and resting limit orders |
| In Paper mode | Simulated at the same rate, so practice costs match Live |
| What Bazaar needs to run | One registered wallet. No payment system, no invoices, no custody of player funds |

The rate of 2 is the recommended starting point and is used throughout. Changing it means changing one number here and one setting at registration.

**How the documents fit**

- [Bazaar: implementation spec](https://claude.ai/artifact/FPsr3nM5x63A7jEyFDEq3q) (main): engines and the farm scene.
- [Bazaar add-ons spec](https://claude.ai/artifact/XR7pbZU5JEz4YBZTHaaukc): the toll, the fill receipt, and costs in the Summary. This spec extends them.
- [Bazaar correction](https://claude.ai/artifact/5mz1RCKScH54bpxuaiZDUb): the troll who keeps the gate.
- [Bazaar spec: Town hall and Privy](https://claude.ai/artifact/3PmtC6EAgz1vAUF69aiMZC): the Costs tab, which gains a column.
- **This spec:** the builder fee, steps 53 to 58. In the repo, save it as `SPEC-REVENUE.md`.

**What this changes in the other documents**

1. **The toll has two parts.** The add-ons spec treats the toll as Phoenix's fee. It is now Phoenix's fee plus the Bazaar fee, shown separately everywhere a toll is shown.
2. **The fill receipt gains two fields:** `exchangeFeeUsdc` and `builderFeeUsdc`. `feeUsdc` stays as their sum, so nothing that reads it breaks.
3. **The Paper fallback fee is corrected.** The add-ons spec used 0.0005 when the rate could not be read. Phoenix's published base rates are 3.5 basis points for taker fills and 0.5 for maker fills, so the fallbacks become 0.00035 and 0.00005.
4. **Live orders go through Flight,** Phoenix's builder route, instead of being sent plain. A plain order is the fallback if that route fails.
5. **Design rule six still stands:** the game never rewards trading more. This spec adds the rules that keep a volume-based income from bending that.

## How Phoenix builder fees work

Phoenix runs a programme called Flight that lets an app attach its own fee to the orders it routes. These are the facts this spec rests on, from Phoenix's [builder codes page](https://docs.phoenix.trade/builder-codes.md) and [fees page](https://docs.phoenix.trade/phoenix/matching-engine/fees.md).

| Fact | What the docs say |
| --- | --- |
| Who can be a builder | Any builder can register on the Flight dashboard at flight.phoenix.trade. No separate approval step is described |
| What registering does | An on-chain instruction links the builder's wallet, called the builder authority, to a Phoenix trader account where fees accrue |
| Setting the rate | In basis points, at registration. No default, minimum, or maximum is given |
| Who pays | The trader, on each routed order, added on top of Phoenix's base fees |
| Which fills | Taker and maker fills, at the same builder rate |
| Phoenix's own fees | 3.5 basis points for taker fills, 0.5 for maker fills |
| Market orders | Builder fee paid directly, in the same transaction as the fill |
| Limit orders | The part that crosses the book at once pays directly. The part that rests and fills later is a pending payment |
| Stop loss, take profit, other conditional orders | All fills are pending payments |
| Pending payments | Sent the next day, must be claimed before withdrawing, and do not expire |
| Routing orders | Once the SDK client is configured with the builder authority, supported order instructions are wrapped automatically |
| Status | Flight support in the Rise SDK is described as currently in beta |

**Two ways a player's Phoenix account can be created**

| Path | Who signs | Limits | Used by Bazaar |
| --- | --- | --- | --- |
| API onboarding | The fee payer. No referral code | None mentioned | Yes. This is the silent setup in the main spec |
| Flight onboarding | An onboarding key held by the builder's backend, plus the fee payer | Each builder has a default allowance, and more means contacting Phoenix | No, unless step 53 shows it is required |

**Not confirmed, and settled by step 53 before anything is built**

- Whether orders from a player set up through API onboarding can be routed through Flight and charged the builder fee. The docs do not say.
- Whether the rate can be changed after registration.
- Whether the builder fee appears as its own figure in fill data.
- The exact SDK configuration names.

The SDK's own Flight guide, `ts/src/flight/README.md` in the Rise repository, could not be fetched while writing this. Step 53 has Claude Code read it from the installed package.

## The rate

The builder fee is 2 basis points per fill. It is low enough that a round trip stays cheap for a beginner and high enough to earn from the first trade.

**Where 2 sits**

| Reference | Fee per fill |
| --- | --- |
| Phoenix taker fee | 3.5 basis points |
| Phoenix maker fee | 0.5 basis points |
| **Bazaar builder fee** | **2 basis points** |
| Hyperdash, a terminal on Hyperliquid | 1.5 basis points |
| Based, a frontend on Hyperliquid | 2.5 basis points |
| Phantom wallet perps, on Hyperliquid | 5 basis points |
| Hyperliquid's ceiling for builders, perps | 10 basis points |

The comparisons are from Hyperliquid, where builder fees are well documented. No published list of what Phoenix builders charge was found.

**What a player pays**

Fees are charged on position size, so leverage multiplies them against the coins loaded.

```
exchangeFee  = notional * exchangeRate      (0.00035 taker, 0.00005 maker)
builderFee   = notional * 0.0002
toll         = exchangeFee + builderFee
roundTripPct = 2 * (exchangeRate + 0.0002) * leverage     as a share of coins loaded
```

| Crew | Leverage | Round trip, total | Of which Bazaar |
| --- | --- | --- | --- |
| 1 worker | 1x | 0.11% of coins | 0.04% |
| 2 workers | 5x | 0.55% of coins | 0.20% |
| 3 workers | 20x | 2.20% of coins | 0.80% |

At 5 basis points the 20x round trip would cost 3.4% of coins. That is the main reason for starting at 2.

**What Bazaar earns, as arithmetic and not as a forecast**

| Trade | Position size | Bazaar fee per fill | Per round trip |
| --- | --- | --- | --- |
| 100 USDC at 5x | 500 | 0.10 | 0.20 |
| 100 USDC at 20x | 2,000 | 0.40 | 0.80 |
| 1,000 USDC at 20x | 20,000 | 4.00 | 8.00 |

Every 1,000,000 USDC of volume routed through the game earns 200 USDC. Income depends entirely on how many people trade.

**Worked example for the unit tests.** Produce on gold, 100 USDC, 20x, entry 200.00, size 10, position size 2,000.

| Case | Expected |
| --- | --- |
| Exchange fee on open, taker | 2,000 \* 0.00035 = 0.70 |
| Builder fee on open | 2,000 \* 0.0002 = 0.40 |
| Toll on open | 1.10 |
| Margin after the toll | 98.90 |
| Liquidation price after the toll | 202 - 98.90/10 = 192.11 |
| Round trip at an unchanged price | 2.20, which is 2.2% of coins |
| Trap filled as a maker, same size | 0.10 + 0.40 = 0.50 |
| Extra crew adding size 5 at 204.00 | Position size 1,020: 0.357 + 0.204 = 0.561 |

**Rate policy**

- **One flat rate** for every market, side, size, and crew.
- **Stated ceiling:** Bazaar will not charge more than 5 basis points. This is published in the game.
- **Raising it** happens only after players are staying, and is announced in the game seven days ahead.
- **Lowering it** can happen at once.

## The builder wallet

The fees are paid to a Phoenix trading account tied to one wallet that Bazaar registers. That wallet is the business's till, and it is treated accordingly.

**Setting it up**

1. Create a new wallet used for nothing else, named `Bazaar builder`. Phoenix's docs recommend a fresh, empty wallet so builder income stays apart from trading collateral.
2. Write the seed phrase down offline. It is never typed into any website, chat, or code editor.
3. Send it a small amount of SOL for transaction fees.
4. On the Flight dashboard, connect it and register as a builder with a fee of 2 basis points.
5. Record two public values: the builder authority (the wallet's address) and the builder trader account Phoenix created.

Step 54 gives click-by-click directions for this.

**Custody rules**

| Rule | Why |
| --- | --- |
| Not the test wallet | It trades on Phoenix, and mixing trading funds with income makes both hard to track |
| Not a Privy wallet | Income should sit behind a seed phrase held directly, not behind an email sign-in |
| A hardware wallet once balances matter | The wallet only signs registration, claims, and withdrawals, so it loses nothing by being slow to use |
| Withdraw on a schedule | Income should not pile up in a trading account |
| One named owner | Oghenekparobor holds the seed phrase. A second copy is stored in a second physical place |

**What goes in the game, and what never does**

| Value | Where it lives | Secret? |
| --- | --- | --- |
| Builder authority address | `NEXT_PUBLIC_BUILDER_AUTHORITY`, in the app's public config | No. It is a public address |
| Builder fee rate | `NEXT_PUBLIC_BUILDER_FEE_BPS`, for display and Paper | No |
| On and off switch | `NEXT_PUBLIC_BUILDER_ENABLED` | No |
| Seed phrase or private key of the builder wallet | Offline only | Yes. Never in the repo, Vercel, Claude Code, or any chat |
| Onboarding key | Not created, because Bazaar uses API onboarding | Would be a server secret if ever needed |

The game only ever tells Phoenix which address the fee belongs to. It cannot move, claim, or withdraw anything from the builder account.

## In the game

The Bazaar fee is never hidden inside another number. Wherever a toll is shown, the two parts are shown.

| Place | What it shows |
| --- | --- |
| Trip panel, before opening | `Toll to enter: about 1.10 (exchange 0.70, Bazaar 0.40)` |
| Toll label at the gate, on a fill | `-1.10 toll`, with a second small line `exchange 0.70, Bazaar 0.40` |
| HUD, while open | The costs line reads `tolls -1.10`, expandable to the two parts |
| Summary panel, on every ending | `Gate tolls` splits into two lines: `Exchange fee` and `Bazaar fee` |
| Town hall, Trades tab | The Tolls column shows the total, and the expanded row shows both parts per fill |
| Town hall, Costs tab | Four totals in place of three: exchange fees, Bazaar fees, rent, bandits |
| Clicking the troll | Opens a short page, `What the troll collects` |

**The `What the troll collects` page, in full**

- The troll collects two fees on every trade: one for Phoenix, the exchange, and one for Bazaar, the game.
- Phoenix charges 0.035% of your position size when your order takes a price, and 0.005% when your order waits and is filled.
- Bazaar charges 0.02% of your position size on every fill. This is how the game pays for itself.
- Fees are charged on position size. A bigger crew means a bigger position, so a bigger toll for the same coins.
- Bazaar will never charge more than 0.05%, and will tell you here a week before any increase.
- Paper mode charges the same tolls in paper coins, so practice costs what the real thing costs.

**Display rules**

- **The troll is one character.** He does not get a second troll or a second gate for the Bazaar fee. One toll, two lines.
- **Percentages for the rate, USDC for the amount.** Basis points are not shown to players.
- **Estimates carry a `~`,** as in the add-ons spec. The Bazaar part is exact when it is computed from the fill's own size and price.
- **Trader tone, not sales tone.** No `only 0.02%`, no `low fees`. State the number.

## Engine and interface changes

The change is small: two new fields on a fill, one config block, and Live orders sent through Flight.

```ts
// added to FillReceipt (add-ons spec)
exchangeFeeUsdc: number;
builderFeeUsdc: number;
// feeUsdc stays, and equals exchangeFeeUsdc + builderFeeUsdc

// added to FillRow and CostRow (Town hall spec)
exchangeFeeUsdc: number;
builderFeeUsdc: number;

// src/engine/builder.ts, new
export interface BuilderConfig {
  enabled: boolean;
  authority: string;        // public address of the builder wallet
  feeRate: number;          // 0.0002
}
export function builderFee(notionalUsdc: number, cfg: BuilderConfig): number;

// added to PriceFeed
getFeeRates(good: Good): Promise<{ taker: number; maker: number }>;
```

**Paper engine**

- Charges `exchangeFee + builderFee` on every simulated fill: open, close, extra crew, part home, and trap fills.
- Uses the taker rate for market fills and the maker rate for trap fills.
- Subtracts the toll from margin, as the add-ons spec already does for fees.

**Live engine**

- The Phoenix client is created with the builder authority, so supported order instructions are wrapped by Flight.
- Every order type the game sends goes through it: market orders, traps, the stop loss, and the take profit.
- The fill receipt takes `exchangeFeeUsdc` from Phoenix where the fill reports it, and `builderFeeUsdc` from the fill if reported, otherwise from `builderFee(notional)`.
- On startup in Live, the game checks that the builder authority is a registered builder. If it is not, the builder route is switched off for that session and a warning is logged.

**The rule that outranks the fee**

- **A player must never be unable to close or protect a trade because the fee route is broken.** Flight support is in beta. If a Flight-wrapped close, stop loss, or added margin fails for a reason other than the player's own balance or rejection, the engine retries it once as a plain order with no builder fee.
- Opening a new trade does not get this fallback. If the route is down, the game says so and the player can try again.
- `NEXT_PUBLIC_BUILDER_ENABLED=false` turns the whole route off without a code change.

**Layer rule**

- Code says `builderFee` and `exchangeFee`. The words troll and toll stay in `ui/` and `game/`, as the correction document requires.

## Collecting the money

Fees reach the builder account in two ways, and only one of them needs any action.

| Kind | Comes from | Arrives | Action needed |
| --- | --- | --- | --- |
| Direct | Market orders, and the part of a limit order that fills at once | In the same transaction as the fill | None |
| Pending | Stop loss and take profit fills, and limit orders that rest before filling | The next day | Claim on the Flight dashboard |

- **Where to look:** the Flight dashboard's Collected funds card shows pending payments waiting to be claimed and the balance already in the builder trader account.
- **Claiming:** press Claim Funds and sign with the builder wallet. Pending payments do not expire, so nothing is lost by waiting.
- **Withdrawing:** press Withdraw to move USDC from the builder trader account to the builder wallet.
- **A large share will be pending.** Every trade closed by the bulls or the bell pays the next day, so the direct balance alone understates income.

**Routine**

| When | What | Who |
| --- | --- | --- |
| Weekly | Claim pending payments, note the amount | Oghenekparobor |
| Monthly | Withdraw to the builder wallet, record it | Oghenekparobor |
| Monthly | Compare income with volume: income should equal routed volume times 0.0002 | Oghenekparobor |
| Any time the wallet signs | Check the site is flight.phoenix.trade before connecting | Oghenekparobor |

**The income record**

One simple sheet, one row per claim or withdrawal: date, kind, amount in USDC, transaction signature, running total. It is the business's own book and is kept outside the game.

**What the game does not do**

- It does not show Bazaar's income to players.
- It does not claim or withdraw. Those are signed by hand with the builder wallet.
- It keeps no server-side count of volume. The dashboard is the source of truth.

## Rules that protect players

A fee on volume pays more when players trade more and with more leverage. The game's sixth design rule says it never rewards trading more. These rules keep the first from eroding the second.

1. **Flat rate.** The same 0.02% for every market, side, size, and crew. No tier that gets cheaper with volume.
2. **No volume rewards.** No streaks, quests, badges, points, or town buildings tied to trade count, volume, or leverage.
3. **No nudges toward size.** The game never suggests a bigger crew, more coins, or another trade. The Trip panel's default crew is 1 worker.
4. **Shown before every trade.** The Bazaar fee appears in the Trip panel before the player commits, as its own figure.
5. **Closing is never blocked for the fee.** The fallback in the engine section is part of this rule.
6. **Nothing charged for moving the player's own coins.** No Bazaar fee on loading coins, taking coins home, building a fence, or sending coins out.
7. **A published ceiling and notice period.** Never above 0.05%, and seven days' notice in the game before any increase.
8. **Paper is free of real cost and honest about simulated cost.** The paper toll is the same size as the real one would be.

**Income that does not depend on volume, for later**

| Idea | What is sold | Why it fits |
| --- | --- | --- |
| Cosmetics | Farm skins, crew outfits, town decorations | Changes nothing about any trade |
| Premium World tools | More favourites, alerts, deeper trader records | Pays for information, not for trading |
| Sponsored farms | A project pays to have its market added as a farm | Paid by the project, not the player |
| Phoenix referral share | A share of referred traders' fees | Needs 10,000 USDC of lifetime volume on the referring account first, and it is not confirmed that it can combine with a builder fee |

None of these are specified here. They are listed so the builder fee is never the only lever and there is never a reason to raise it under pressure.

## Build steps

Six steps, numbered 53 to 58 to continue from the Town hall and Privy spec. One step at a time, each with its own prompt or directions from Claude in chat.

| # | Step | Owner | Done when |
| --- | --- | --- | --- |
| 53 | Flight facts, no code changed. Read the Flight guide and the Flight examples in the installed Rise package, then report: the client config names, whether a player set up through API onboarding can be routed and charged, whether the rate can be changed later, where the builder fee appears in a fill, and which order types are wrapped | Claude Code | A written report answering every open question on Flight below |
| 54 | Builder registration: create the `Bazaar builder` wallet, register on the Flight dashboard at 2 basis points, record the builder authority and builder trader account | Oghenekparobor, with click-by-click directions | The dashboard shows Bazaar as a registered builder with the right fee |
| 55 | Fees in maths and Paper: `builder.ts`, the two-part toll, corrected fallback rates, new receipt fields, unit tests from the worked example | Claude Code | Tests pass, and `/debug` shows exchange and Bazaar fees as separate numbers on a Paper trade |
| 56 | Flight in Live: client configured with the builder authority, all order types routed, startup check, the close fallback, the off switch | Claude Code, Oghenekparobor | One tiny Live round trip appears on the Flight dashboard as collected fees, and a forced route failure still lets the trade close |
| 57 | Showing it: Trip panel line, toll label, Summary lines, Town hall columns, and the `What the troll collects` page | Claude Code | Every place in the In the game table shows both parts, and they add up to the toll |
| 58 | Operations: first claim and first withdrawal done by hand, income sheet started, then redeploy | Oghenekparobor | One claim and one withdrawal are recorded with their transaction signatures |

**Order and dependencies**

- Step 53 comes first and decides whether the rest goes ahead as written.
- Step 54 can happen any time after step 53. Nothing in the code depends on the seed phrase, only on the public address.
- Step 55 builds on the fee work in add-ons step 24.
- Step 56 builds on the Live fill receipts in add-ons step 25, and on the wallet interface in step 49 if Privy is already in.
- Step 57 builds on the toll gate scene in add-ons step 26 and the Town hall in step 46. Where those are not built yet, do the Trip panel line and Summary lines only.
- Commit after every passed step.

**If only part fits before the deadline**

1. Steps 53 and 54: the facts and the registration.
2. Step 56 for market orders only, with the off switch.
3. The Trip panel line and the Summary lines from step 57.

That is enough to say, truthfully, that the game already earns on every trade and shows the player exactly what it takes.

## Open questions, risks, and cut order

**Flight, answered by step 53**

- [ ] Can orders from a player set up through API onboarding be routed through Flight and charged the builder fee? If only Flight-onboarded players can, Bazaar needs an onboarding key on a server and is bound by Phoenix's onboarding allowance.
- [ ] Can the fee rate be changed after registration, and how?
- [ ] Is there a maximum or minimum builder fee?
- [ ] Does a fill report the builder fee separately from the exchange fee?
- [ ] Are conditional orders and limit orders wrapped on the shared-margin account the game registers?
- [ ] Does routing through Flight change how many transactions or approvals an action needs?

**Business, answered by asking Phoenix**

- [ ] Can a builder fee and a referral share both apply to the same player?
- [ ] What is the default onboarding allowance, in case Flight onboarding turns out to be required?
- [ ] Are there terms a builder must accept, and do they restrict where players may be located?

**Risks**

| Risk | Effect | Response |
| --- | --- | --- |
| Flight is in beta | A routed order fails | The close fallback, and the off switch |
| API-onboarded players cannot be charged | No income without a backend | Step 53 finds out first. If so, add a small server route holding only the onboarding key, and ask Phoenix for a larger allowance |
| The fee makes Bazaar dearer than Phoenix direct | Experienced traders leave for the exchange | Accept it. Bazaar is for people who would not trade on an order form, and the rate is kept low |
| Income tempts the game toward pushing volume | Players are harmed and trust is lost | The eight rules in this document, and income that does not depend on volume |
| The builder wallet is lost or taken | Income is lost | Seed phrase offline in two places, hardware wallet, withdraw monthly |
| A fake Flight site | The builder wallet is drained | Type the address by hand, check it before connecting, and never sign anything the dashboard did not prompt for |
| The rate cannot be changed later | The first number is permanent, or a change means a new builder wallet | Confirm in step 53 before step 54. Until then treat 2 as final |
| Rules on charging trading fees where players live | Legal exposure | Not assessed here. Get advice before marketing the game beyond a demo |

**Cut order if time runs short**

1. The `What the troll collects` page. Keep the two-part lines.
2. Town hall columns. Keep the Trip panel and Summary.
3. Routing for traps and conditional orders. Keep market orders.
4. The startup check.

Never cut once the fee is live: the Bazaar fee shown before every trade, the close fallback, and the off switch.

## Sources

- [Phoenix docs: Builder codes overview](https://docs.phoenix.trade/builder-codes.md)
- [Phoenix docs: Fees](https://docs.phoenix.trade/phoenix/matching-engine/fees.md)
- [Phoenix docs: Referral program](https://docs.phoenix.trade/incentive-programs/referral-program.md)
- [Phoenix docs: Trader Onboarding](https://docs.phoenix.trade/sdk/register.md)
- [Rise SDK repository](https://github.com/Ellipsis-Labs/rise-public)
- [Hyperliquid docs: Builder codes](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/builder-codes)
- [CoinGecko research: top Hyperliquid builders](https://www.coingecko.com/research/publications/top-hyperliquid-builders)
- [Hyperdash: builder codes explained](https://hyperdash.com/learn/hyperliquid-builder-codes-explained-how-third-party-apps-earn-fees-on-chain)
