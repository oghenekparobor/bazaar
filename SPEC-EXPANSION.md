# Bazaar expansion spec: weather, order actions, town, and the World

Dec 3, 2026 · @Oghenekparobor

**Corrected on 3 December 2026.** Flood, weather on World plots, the flood post, dry streak, and gutter are replaced. Where this document mentions them, [Bazaar correction: bears, fire, and the bull station](https://claude.ai/artifact/5mz1RCKScH54bpxuaiZDUb) wins.

## Summary

This spec adds weather, three order actions, a town, leaderboards, and the World: an endless map of real traders' farms that the player can visit, favourite, and copy. It extends [Bazaar: implementation spec](https://claude.ai/artifact/FPsr3nM5x63A7jEyFDEq3q) (main spec) and [Bazaar add-ons spec](https://claude.ai/artifact/XR7pbZU5JEz4YBZTHaaukc) (rent, toll, bandits, sandbags).

| Group | On screen | Job | Trigger |
| --- | --- | --- | --- |
| Weather | Wind | Volatility | Price range over the last 5 minutes against that market's normal |
| Weather | Stampede | A sudden violent move | A 60-second move far beyond normal |
| Weather | Crowded row | Which side of the market is crowded, and why rent is high | Annualised funding rate |
| Order actions | Trap | Limit order | An order resting at a price |
| Order actions | Extra crew | Increase position | Player adds size to the open position |
| Order actions | Send part home | Partial close | Player closes a share of the position |
| World | Endless map of farms | Other traders' live positions | Open positions of real Phoenix traders |
| World | Visit, copy, favourite | See a trader's farm, open the same trade with your own settings, follow them | Player action |
| Town | Buildings at home | The player's lifetime record | Trade history |
| Town | Leaderboards | Ranking of traders | 7-day results |

**How the documents fit**

- **Main spec owns:** scope, the farm scene, base mapping, the `TradingEngine` contract, both engines, steps 1 to 22.
- **Add-ons spec owns:** rent collector, toll gate, bandits, sandbags, net cash stack, steps 23 to 28.
- **This spec owns:** everything in the table above, steps 29 to 43. In the repo, save it as `SPEC-EXPANSION.md`.
- **If they disagree:** this spec wins for the items above, the others win for theirs.

**What this changes in the other specs**

1. **The World replaces "visiting other players".** The player opens a world of live traders instead of visiting one town at a time.
2. **"No backend" ends for the World only.** Phoenix has no endpoint that lists traders, so the World needs a small read-only service that discovers them. It holds no wallet keys and no funds. Trading stays entirely in the browser.
3. **Crew size follows effective leverage.** Extra crew changes leverage mid-trade, so the worker count is now a band: under 3x is 1 worker, 3x to 10x is 2, over 10x is 3. Opening at 1x, 5x, or 20x still shows 1, 2, or 3.
4. **One open position at a time still holds.** A trap can only be set when no position is open, and only one trap at a time.

**Recommended order against the 8 December deadline**

| Priority | Work | Why |
| --- | --- | --- |
| 1 | Finish the farm scene and add-ons (steps 17 to 28) | Nothing here works without them |
| 2 | Weather (steps 29, 30) | Read-only, small, makes the scene feel alive |
| 3 | World lite (steps 35 to 39) | The strongest thing to show a judge: walk through real traders' farms and copy one |
| 4 | Order actions (steps 31 to 34) | Real trading depth, less visible in a short demo |
| After the deadline | Favourites signals, town, leaderboards (steps 40 to 42) | Valuable for retention, not for a first impression |

This is more work than the days left allow in full. The cut order at the end says what to drop first.

## Context from the other specs

These are the terms this document relies on. Full definitions live in the spec named in the last column.

| Term | Meaning | Defined in |
| --- | --- | --- |
| Farm | A market: SOL gold mine, BTC tree lot (lumber), ETH cattle pen (meat) | Main |
| Produce pile, IOU crates | Long, short | Main |
| Crew | Workers on the farm. Count shows leverage | Main, changed here |
| Buyer queue | Price direction over the last 60 seconds | Main |
| Cash stack | Net money: price result minus tolls minus rent | Add-ons |
| Flood | Liquidation risk from 0 to 1. Clouds at 0.5, rain at 0.75, washed away at 1 | Main |
| Gutter, bell | Stop loss, take profit | Main |
| Toll gate, bandits | Fee and slippage, shown at every fill | Add-ons |
| Rent collector | Funding, collected every five minutes | Add-ons |
| Sandbags | Added margin | Add-ons |
| `TradingEngine`, `Position`, `EngineState`, `PriceFeed` | The contract both engines implement | Main, extended in Add-ons |
| Trip panel | The panel where a trade is set up | Main |

**Rules carried over unchanged**

- Nothing that carries meaning happens unless a number from the position, the price feed, or the exchange causes it. No random events.
- Every event has one job. Where two events could be confused, this spec says how they differ.
- The real USDC number is always visible next to any picture of a gain or loss.
- `math.ts` and `mapping.ts` stay pure functions with unit tests. The scene never does maths.
- The scene and HUD read the store only.

## Wind (volatility)

Wind shows how jumpy a market is right now compared with its own normal. It is a warning only and never moves the flood by itself.

- **Measure:** `range5m` = (highest mark minus lowest mark over the last 300 seconds) / current mark.
- **Normal:** `typical5m` = the median of (high minus low) / close across that market's 5-minute candles for the last 24 hours.
- **Wind:** `windRatio = range5m / typical5m`. Each market is measured against itself, so gold and lumber are judged fairly.

| Level | `windRatio` | Flag on the watchtower | Scene |
| --- | --- | --- | --- |
| Calm | Under 0.75 | Hangs limp | Still |
| Breeze | 0.75 to 1.5 | Flutters | Trees and crops sway gently |
| Strong | 1.5 to 3 | Straight out | Strong sway, clouds drift fast |
| Gale | 3 and over | Snapping, torn edge | Wind streaks across the scene, loose items roll |

- **Where:** each farm has a small flag showing its own market's wind. The scene-wide effects follow the active farm, or the selected farm when no trade is open.
- **Trip panel line, before opening:** `Wind: strong. A normal gust right now covers 40% of the way to the flood with this crew.` The number is `gustReach = range5m / distanceToFlood`, where `distanceToFlood` is the fraction between entry and liquidation price.
- **HUD line, while open:** the same sentence, using the live distance to the flood.
- **What it teaches:** leverage that is safe in calm weather is not safe in a gale.
- **How it differs from the others:** wind is five minutes of choppiness in any direction. The buyer queue is direction over 60 seconds. A stampede is one violent burst.

## Stampede (a sudden violent move)

A stampede shows a single burst of price movement far beyond normal, the kind that can carry the flood most of the way in seconds.

- **Measure:** `move60` = the absolute price change over the last 60 seconds, as a fraction.
- **Normal:** `typical60` = the median absolute 1-minute change across the last 24 hours of 1-minute candles.
- **Trigger:** `move60 >= max(0.005, 4 * typical60)`. The 0.5% floor stops a very quiet market from firing on tiny moves.
- **Duration:** stays on screen while the trigger holds, with a minimum of 5 seconds. After it ends, it cannot fire again for 60 seconds.
- **Scene:** a herd of buyers runs across the market with dust behind them, and the screen shakes once for one second. They run toward the sales desk when price jumped up, and away from it when price dropped.
- **Banner:** `Stampede: gold up 0.9% in a minute`. Green when the move helps the open position, red when it hurts, neutral when no trade is open.
- **Mechanics:** none. The flood still moves only from price against liquidation price. The stampede explains why it just moved so fast.
- **Works with no trade open:** yes, for the selected farm. It shows the player what they would have faced.

## Crowded row (which side is crowded)

The crowded row shows which side of a market most traders are leaning on, which is the reason rent is high or low.

- **Why funding, not a head count:** in a perp, total long size always equals total short size, because every contract has both a buyer and a seller. "More longs than shorts" cannot be measured by size. The funding rate is the market's own measure of which side is crowded: the crowded side pays the other.
- **Data:** `annualized_funding_rate` and `open_interest` from Phoenix latest market stats, refreshed every 60 seconds.
- **Crowded side:** rate above zero means the produce (long) side is crowded. Below zero means the IOU (short) side is crowded.

| Level | Annualised funding, absolute | Rival crews drawn on the crowded side |
| --- | --- | --- |
| Quiet | Under 5% | 0 |
| Busy | 5% to 20% | 2 |
| Packed | 20% and over | 5 |

- **Scene:** rival NPC crews work small plots beside the farm on the crowded side. Produce plots on the left for a crowded long side, IOU plots on the right for a crowded short side.
- **Trip panel line, before choosing a side:** `Produce side is packed: you would pay about 0.36 rent per hour` or `IOU side is being paid: you would earn about 0.36 per hour`.
- **HUD, while open:** the add-ons rent line gains a reason: `Rent: paying 0.36 per hour, the row is packed`.
- **Market size:** `open_interest` appears on the farm signpost as `Market size: 1.2M`. It is information only.
- **Thresholds:** 5% and 20% are starting values. Tune them after looking at a week of real Phoenix funding.
- **How it differs from the rent collector:** the collector shows what the player paid. The crowded row shows why, and shows it before the player commits.

## Traps (limit orders)

A trap is an order that waits at a price the player chooses and opens the trade when price walks into it.

- **Where to set one:** the Trip panel gains a second button beside Start harvest: Set a trap.
- **Price:** three presets, 0.5%, 1%, and 2% better than the current mark, or an exact price. Better means below mark for produce (long) and above mark for IOU (short).
- **Blocked price:** a trap on the wrong side of mark would fill at once, so the panel refuses it with `Price is already there. Use Start harvest.`
- **Scene:** a net trap with a price tag is laid on the road outside the chosen farm. The crew waits at home. The watchtower chart shows the trap as a line.
- **Coins:** the coins chosen for the trade are reserved while the trap is set and shown as `Reserved for trap` in the HUD.
- **When it springs:** the trap snaps shut, the crew sets out, pays the toll at the gate, and starts work. The trade is then an ordinary open position.
- **No bandits:** a trap fills at its price or better, so there is never slippage. The road past the gate is always clear for a sprung trap.
- **Toll:** resting orders can carry a different fee from market orders. Use the fee Phoenix reports for the fill.
- **Gutter and bell:** the player can choose both when setting the trap. They are placed together with it where Phoenix supports attached conditional orders, otherwise straight after the fill.
- **Picking it up:** a Pick up trap button cancels the order and frees the coins. One wallet approval in Live.

| State | Meaning | Scene |
| --- | --- | --- |
| Set | Order resting, nothing filled | Open net with price tag |
| Partly sprung | Some size filled, the rest still resting | Net half closed, crew already working, HUD shows `Trap 60% filled` |
| Sprung | Fully filled | Net closed, then removed |
| Picked up | Cancelled by the player | Net removed, coins freed |

**Rules**

- One trap at a time, and only when no position is open.
- A partly sprung trap keeps resting. Position size is read from the engine, so the pile grows as more fills arrive.
- **Live:** a Phoenix limit order through the Rise SDK. The trap keeps waiting on the exchange while the tab is closed.
- **Paper:** checked on every price tick. After the tab was closed, the engine replays the missed 1-minute candles in order, and inside each candle checks the move against the player first, so results are never flattering.
- **What it teaches:** patience has a price advantage, and a trap that is never reached costs nothing.

## Extra crew (increase position)

Extra crew adds size to the open position without adding coins, so leverage rises and the flood comes closer.

- **Control:** a Send extra crew button beside Gutter, Bell, and Sandbags, with three presets: add 25%, 50%, or 100% of the current size.
- **Before confirming:** the panel shows the new average entry price, the new price where the flood takes the farm, and the new leverage. The player must see the flood move before they approve.
- **Effect:** size goes up, entry becomes the size-weighted average, margin stays the same, liquidation price moves closer.
- **Scene:** workers walk out from home, pass the toll gate (toll and possibly bandits, as on any fill), and join the crew. The pile grows one size.
- **Crew count:** follows effective leverage: under 3x is 1 worker, 3x to 10x is 2, over 10x is 3.
- **Blocked when:** no position is open, the result would exceed the market's maximum leverage, or another action is pending.
- **Gutter and bell:** prices stay where they are. If the new entry leaves the gutter on the wrong side of mark, the HUD flags it in red and asks the player to move it.
- **Clean split with sandbags:** extra crew changes size and leaves coins alone. Sandbags change coins and leave size alone. A player who wants both does both.
- **Live:** a market order on the same side. **Paper:** fill from the order book estimate, as in the add-ons spec.

## Send part home (partial close)

Sending part home closes a share of the position and banks that share of the result, while the rest keeps working.

- **Control:** a Send part home button, with three presets: 25%, 50%, or 75% of the current size. Pack up remains the way to close everything.
- **Effect:** size drops by the chosen share. Entry price stays the same. That share of the price result is realised and goes to the vault with that share of the margin, minus the toll.
- **Scene:** carriers take that share of the cash stack through the toll gate and home. The pile shrinks one size. The remaining crew keeps working.
- **Flood, Paper:** unchanged, because margin and size fall by the same share.
- **Flood, Live:** read from Phoenix. On a shared-margin account it usually moves away, because the same coins now back a smaller position.
- **Gutter and bell:** stay at their prices and now protect the smaller position. In Live, resize the conditional orders if Phoenix ties them to a fixed size.
- **Summary:** each part sent home adds a line to the final Summary panel, so the full story of the trade is visible at the end.
- **Blocked when:** no position is open, the remaining size would fall below the market's minimum order size, or another action is pending.
- **What it teaches:** taking some profit and letting the rest run is a real choice, with a real toll each time.

## The World

The World is an endless map where every plot is a real trader with a live position on Phoenix. The player can walk it, visit any farm, copy its trade with their own settings, and favourite traders to come back to.

### The map

- **Entry:** a World signpost at the edge of the home scene, and a World button in the HUD.
- **A plot is one open position.** A trader with two positions has two plots side by side.
- **Endless:** plots load in pages of 24 as the player pans or scrolls toward the edge. When the feed runs out, the map ends in fog labelled `Edge of the known world`, and new plots appear there as traders are discovered.
- **Order:** the map is laid out in the order of the chosen sort, spiralling outward from the centre, so the most relevant plots are nearest.
- **Sorts:** Biggest harvests (position value, the default), Best run (unrealised result in percent), Newest.
- **Filters:** gold, lumber, meat. Produce or IOU.
- **Refresh:** the feed refreshes every 60 seconds. Plots update in place and do not jump position while the player is looking.
- **The player's own farm** appears on the map with a `You` flag when they have a live position.

**What a plot shows at a glance**

| Seen on the plot | Meaning | Source |
| --- | --- | --- |
| Gold mine, tree lot, or cattle pen | Market | Position market |
| Produce pile or IOU crates | Long or short | Position side |
| 1, 2, or 3 workers | Leverage band | Position value against account collateral |
| Clear sky, clouds, or rain | Their flood stage | Their distance to liquidation |
| Cash stack, green or red, five heights | Their unrealised result in percent | Position PnL |
| Signpost | Shortened wallet address, for example `7xKp...3fQa` | Trader authority |
| Star | The player has favourited this trader | Local favourites |

Risk is drawn as large as reward. A farm making money under rain looks like a farm under rain.

### Visiting a farm

- **Open:** click a plot. The view moves into that trader's farm, read-only, drawn by the same mapping as the player's own: buyer queue, cash stack, flood, and gutter and bell lines when the trader has conditional orders.
- **Live data:** the visit reads the trader's state directly from Phoenix and refreshes every few seconds.
- **Position panel:** market, side, size, entry, mark, leverage, result in USDC and percent, time open, distance to flood.
- **Record panel:** last 10 closed trades with results, 30-day result, and the number of times the trader has been washed away. All from Phoenix public history.
- **Buttons:** Copy this harvest, Favourite, Back to the World.
- **Idle trader:** if they have no open position, the farm stands idle and the record panel is still shown.

### Copy this harvest

- **What is copied:** the market and the side. Nothing else.
- **What the player sets:** coins, crew size, gutter, and bell, in the normal Trip panel, which opens prefilled with the farm and side.
- **Comparison shown in the panel:** `They entered at 198.20. You would enter near 201.05.` and `Their flood line: 189.10. Yours with this crew: 191.00.`
- **Match their lines:** one optional switch copies the trader's gutter and bell prices, when those prices are still on the valid side of the current mark.
- **One-time copy:** after opening, the player's trade is their own. It does not close when the copied trader closes.
- **Tag:** the position remembers `copiedFrom`, the HUD shows `Copied from 7xKp...3fQa`, and when that trader packs up the player gets a notice with a Pack up button.
- **Warning line, always shown:** `Copying a trade does not copy its result. Your entry, crew, and timing are different.`
- **Paper mode:** copying works in Paper, which makes it safe to try and easy to demo.

### Favourites

- **Star a trader** from a plot or a visit. Favourites are stored on the device, keyed to the connected wallet.
- **Favourites list:** a panel showing each one's current state, for example `Working gold, produce, 2 workers, +4.2%`, `Idle`, or `Washed away 2 hours ago`. Clicking one visits the farm.
- **Signals while the game is open:** favourites are checked every 30 seconds. A notice appears when one opens, packs up, or is washed away. An open notice carries a Copy button.
- **No automatic copying.** Every trade is signed by the player's own wallet, and Phoenix has no documented way for an app to trade on a player's behalf without that. The game never opens a trade the player did not approve.

### Rules for the World

- Wallet addresses are public on-chain data. Show them shortened, never attach names, and never show anything that is not public on Phoenix.
- Never rank or sort by leverage.
- Liquidation fills are ignored when discovering traders, because the signer of that transaction is the liquidator.
- Every number on a plot carries the time it was read. Data older than 5 minutes is drawn faded.

## Town building

The town is the player's lifetime record, drawn as buildings around their home. It never changes how a trade works and it cannot be bought.

- **Where:** the home corner of the scene grows from a single hut into a small town.
- **Source:** everything is derived from the wallet's trade history, so a town cannot be faked and survives a cleared browser.
- **Design rule:** no building grows from volume, number of trades alone, or leverage. A game that rewards trading more would push players to overtrade with real money.

| Building | Grows with | Level 1 to 5 at |
| --- | --- | --- |
| Vault | Net realised result, all time, in USDC | 50, 250, 1,000, 5,000, 25,000 |
| Bell tower | Trades closed by the bell | 1, 5, 15, 40, 100 |
| Gutter works | Trades that had a gutter set | 1, 5, 15, 40, 100 |
| Storehouse | Trades closed without being washed away | 3, 10, 30, 80, 200 |
| Well | Current streak of trades without a wash-away | 5, 10, 25, 50, 100 |
| Flood post | One notch per wash-away. Notches are never removed | No levels |

- **Honest record:** the flood post stands in the middle of the town. A rich vault beside a heavily notched post tells the true story.
- **A vault below zero** is drawn empty with the net figure shown in red.
- **Live town:** built from Phoenix public history for the wallet: trade history, PnL, and liquidation history.
- **Practice town:** Paper trades build a separate town, drawn in outline and labelled `Practice`. It is stored on the device.
- **Other traders' towns:** a visit in the World shows that trader's town in the corner of their farm, built from the same public data.
- **Limit:** bell and gutter counts need to know how a trade was closed. If Phoenix history does not show that, those two buildings appear only for the player's own trades made in the game, tracked on the device.

## Leaderboards

Leaderboards rank the traders the World has discovered over the last 7 days. Every row opens that trader's farm, so a board is another way into the World.

| Board | Ranks by | To qualify |
| --- | --- | --- |
| Richest harvest | 7-day result in USDC | At least 3 closed trades |
| Best return | 7-day result as a percent of average account value | At least 5 closed trades and 100 USDC average account value |
| Longest dry streak | Consecutive trades without a wash-away | At least 10 trades |

- **Where:** a notice board building in the town square, and a tab in the World.
- **Row:** rank, shortened address, the ranked figure, wash-aways in the period, and a Visit button.
- **Player's own row** is pinned at the bottom with their rank, when they qualify.
- **Source:** the World service asks Phoenix for each known trader's PnL and account values once an hour and stores the boards.
- **Scope:** every trader the World has discovered on gold, lumber, and meat. Traders who have used Bazaar carry a small badge, once the game records which wallets are its own.
- **Stated plainly on the board:** `Ranks traders this game has seen in the last 7 days. Past results do not predict future ones.`
- **Not ranked:** leverage, trade count, or volume.
- **Paper trades** are never on a board.

## Formulas and worked examples

These go in `math.ts` with unit tests. `m` is the Paper maintenance margin, 0.01, and `margin` is as defined in the add-ons spec.

```
// weather
range5m       = (maxMark300s - minMark300s) / mark
windRatio     = range5m / typical5m
gustReach     = range5m / distanceToFlood          distanceToFlood = |entry - liq| / entry
move60        = |mark / mark60sAgo - 1|
stampede      = move60 >= max(0.005, 4 * typical60)
crowdedSide   = annualizedFunding > 0 ? long : short

// crew
leverage      = size * entry / margin
workers       = leverage < 3 ? 1 : leverage <= 10 ? 2 : 3

// extra crew, adding addSize at fillPrice
newSize       = size + addSize
newEntry      = (size * entry + addSize * fillPrice) / newSize
liq (long)    = newEntry * (1 + m) - margin / newSize

// send part home, share p at fillPrice (long)
closedSize    = p * size
realised      = closedSize * (fillPrice - entry)
toVault       = p * margin + realised - fee
remaining     = size * (1 - p), margin * (1 - p), entry unchanged

// trap price, pct better than mark
trap (long)   = mark * (1 - pct)
trap (short)  = mark * (1 + pct)
```

| Case | Inputs | Expected |
| --- | --- | --- |
| Wind level | High 201.00, low 199.80, mark 200.40, `typical5m` 0.0025 | `range5m` = 0.00599, `windRatio` = 2.40, Strong |
| Gust reach | Same wind, 20x long, `distanceToFlood` = 0.04 | 0.15, shown as 15% |
| Calm | `range5m` 0.0015, `typical5m` 0.0025 | 0.60, Calm |
| Stampede fires | `typical60` 0.0008, move 0.009 | Threshold 0.005, fires |
| Stampede silent | Same, move 0.004 | Does not fire |
| Stampede floor | `typical60` 0.002, move 0.006 | Threshold 0.008, does not fire |
| Crowded, packed long | Annualised funding +0.24 | Long side, Packed, 5 rival crews |
| Crowded, busy short | Annualised funding -0.08 | Short side, Busy, 2 rival crews |
| Quiet | Annualised funding +0.03 | Quiet, none |
| Workers | Leverage 1, 5, 7.55, 20 | 1, 2, 2, 3 |
| Extra crew | Long, margin 100, size 2.5 at 200.00, add 1.25 at 204.00 | Size 3.75, entry 201.3333, liq 176.68, leverage 7.55 |
| Before extra crew | Same position before the add | liq = 202 - 100/2.5 = 162.00 |
| Part home | Long, size 10 at 200.00, margin 100, send 50% at 204.00, fee rate 0.0005 | Realised 20.00, fee 0.51, to vault 69.49 |
| After part home | Remaining size 5, margin 50 | liq = 202 - 50/5 = 192.00, unchanged |
| Trap price | Long, mark 200.00, 1% better | 198.00 |
| Trap refused | Long trap at 201.00 with mark 200.00 | Rejected: price is already there |

## Interface additions

Everything here is added to the contract in the main spec, as already extended by the add-ons spec. Nothing existing is removed.

```ts
// weather, added to PriceFeed
export type WindLevel = "calm" | "breeze" | "strong" | "gale";
export interface Weather {
  wind: WindLevel;
  windRatio: number;
  range5m: number;
  stampede: { direction: "up" | "down"; movePct: number; since: number } | null;
}
export interface Crowd {
  side: Side | null;                     // null when quiet
  level: "quiet" | "busy" | "packed";
  annualizedFunding: number;
  openInterest: number;
}
subscribeWeather(good: Good, listener: (w: Weather) => void): () => void;
getCrowd(good: Good): Promise<Crowd>;

// order actions
export interface Trap {
  good: Good; side: Side;
  price: number;
  collateralUsdc: number; leverage: number;
  size: number; filledSize: number;
  stopPrice: number | null; takeProfitPrice: number | null;
  setAt: number;
}
export interface PartHome { share: number; realizedPnl: number; feeUsdc: number; toVault: number; at: number }

// added to EngineState
trap: Trap | null;

// added to Position
partsHome: PartHome[];
copiedFrom: string | null;               // trader authority, set by the UI on a copy

// added to TradingEngine
setTrap(params: OpenParams & { price: number; stopPrice?: number; takeProfitPrice?: number }): Promise<void>;
pickUpTrap(): Promise<void>;
sendExtraCrew(addSize: number, expectedPrice: number): Promise<void>;
sendPartHome(share: number, expectedPrice: number): Promise<void>;

// the World, a separate read-only module (src/world/)
export interface WorldPlot {
  authority: string;                     // trader wallet
  good: Good; side: Side;
  size: number; entryPrice: number; markPrice: number;
  notionalUsdc: number;
  workers: 1 | 2 | 3;
  flood: number;                         // 0 to 1
  pnlPct: number;
  openedAt: number; readAt: number;
}
export type WorldSort = "biggest" | "bestRun" | "newest";
export interface WorldFeed {
  getPage(q: { good?: Good; side?: Side; sort: WorldSort; cursor?: string }): Promise<{ plots: WorldPlot[]; nextCursor: string | null }>;
  getTrader(authority: string): Promise<TraderView>;   // live position plus record, read from Phoenix
  getBoard(board: "richest" | "bestReturn" | "dryStreak"): Promise<BoardRow[]>;
}
export interface TraderView {
  authority: string;
  positions: WorldPlot[];
  stopPrice: number | null; takeProfitPrice: number | null;
  last10: { good: Good; side: Side; pnlUsdc: number; closedAt: number }[];
  pnl30dUsdc: number;
  washAways: number;
  town: TownStats;
}
export interface TownStats {
  netRealisedUsdc: number; bells: number | null; gutters: number | null;
  cleanTrades: number; dryStreak: number; washAways: number;
}
export interface BoardRow { rank: number; authority: string; value: number; washAways7d: number }

// favourites, stored on the device
getFavourites(wallet: string): string[];
toggleFavourite(wallet: string, authority: string): void;
```

**Contract rules**

- `setTrap` rejects when a position or a trap already exists, or when the price is on the wrong side of mark.
- `sendExtraCrew` and `sendPartHome` each produce a `FillReceipt`, so the toll gate and bandits play as on any fill.
- The World module never imports an engine and can never sign anything. Copying only prefills the Trip panel.
- `bells` and `gutters` in `TownStats` are `null` when the source cannot tell how a trade was closed.

## Data sources and the World service

Everything except finding traders can be read straight from Phoenix in the browser. Finding traders needs a small service, because Phoenix documents no endpoint that lists traders or ranks them.

**What Phoenix gives, per the docs index**

| Need | Phoenix source | Auth | Checked |
| --- | --- | --- | --- |
| Wind and stampede | Mark price stream, [candles](https://docs.phoenix.trade/api/exchange/get-candles-v2.md) | None | Index only |
| Crowded row, market size | [Latest market stats](https://docs.phoenix.trade/api/exchange/get-latest-market-stats-by-symbol.md): `annualized_funding_rate`, `open_interest` | None | Page read |
| Traps | [Order types](https://docs.phoenix.trade/phoenix/matching-engine/order-types.md), [SDK orders](https://docs.phoenix.trade/sdk/orders.md) | Wallet signs | Index only |
| Gutter and bell with a trap | [Take profit and stop loss](https://docs.phoenix.trade/phoenix/matching-engine/take-profit-stop-loss.md), attached conditional orders | Wallet signs | Index only |
| A visited trader's live position | [Trader state](https://docs.phoenix.trade/api/trader/get-trader-state.md), [positions](https://docs.phoenix.trade/api/trader/list-user-positions.md) | None | Index only |
| A trader's record and town | [Trade history](https://docs.phoenix.trade/api/trader/get-trader-trade-history-v2.md), [PnL](https://docs.phoenix.trade/api/trader/get-trader-pnl.md), [liquidation history](https://docs.phoenix.trade/api/trader/get-user-liquidation-history.md), [portfolio values](https://docs.phoenix.trade/api/trader/get-trader-portfolio-values.md) | None | Index only |
| Recent fills per market | [Market fills](https://docs.phoenix.trade/api/exchange/get-market-fills.md): `GET /v1/trades/{symbol}/fills` | None | Page read |
| A list of traders, or a leaderboard | Not in the docs index | n/a | Index read |

"Index only" means the page exists in the [Phoenix docs index](https://docs.phoenix.trade/llms.txt) but its fields have not been read yet. Step 31 and step 35 read them.

**The gap.** A market fill carries a price, a size, a time, a transaction signature, and the instruction type. It carries no trader address. So the trader behind a fill has to be read from the transaction itself.

**How the World service finds traders**

1. Every 60 seconds, fetch new fills for SOL, BTC, and ETH, using the cursor from the last run.
2. Drop fills whose instruction type is a liquidation, because the signer there is the liquidator.
3. For each remaining transaction signature, fetch the transaction from Helius and read the signing wallet. That is the trader.
4. Keep a list of known traders with the time each was last seen.
5. For traders seen in the last 72 hours, read their open positions from Phoenix.
6. Store one row per open position in gold, lumber, or meat, with the fields in `WorldPlot`.
7. Serve pages of 24 from `GET /api/world`, sorted and filtered as asked.
8. Once an hour, read each known trader's 7-day PnL and account values and rebuild the three boards.

**Service shape**

| Piece | Choice |
| --- | --- |
| Code | Route handlers in the same Next.js app, under `src/app/api/` |
| Schedule | Vercel Cron, every minute for discovery, hourly for boards |
| Store | Upstash Redis: a sorted set per sort order, a hash per plot |
| Secrets | The Helius key moves server-side as `HELIUS_API_KEY`. No wallet keys anywhere |
| Browser | Calls `/api/world` for the map and boards, and Phoenix directly for a visit |

**Limits to say out loud**

- The World only knows traders whose orders it has seen as takers. A trader who only rests limit orders is found the first time they take.
- A wallet trading through a delegate or a bot key may appear under that key, not the owner's.
- Market makers and bots will be on the map. Positions open for under 5 minutes are hidden by default to keep it readable.
- Phoenix rate limits are not documented in what was read. The crawler caps its calls per run and backs off on errors.

**World lite, for the deadline.** Skip the growing list. One run reads the last 6 hours of fills, resolves traders, and keeps the 48 biggest open positions: two pages. Refresh every 60 seconds. The map, visit, and copy all work the same.

## Build steps

Fifteen steps, numbered 29 to 43 to continue from the add-ons spec. One step at a time, each with its own prompt from Claude in chat.

**Weather**

| # | Step | Owner | Done when |
| --- | --- | --- | --- |
| 29 | Weather data: wind, stampede, and crowd in `priceFeed.ts` and `math.ts`, with unit tests from the worked examples | Claude Code | Tests pass, `/debug` shows wind level, stampede state, and crowd for all three markets |
| 30 | Weather scene and HUD: flags, sway, wind streaks, stampede herd and banner, rival crews, Trip panel lines | Claude Code | Forcing each level from `/debug` shows the right scene |

**Order actions**

| # | Step | Owner | Done when |
| --- | --- | --- | --- |
| 31 | Phoenix facts, no code changed. Report: how to place and cancel a limit order on the account type the game uses, whether conditional orders can be attached to it, how to add to and reduce a position, and whether conditional orders are tied to a size | Claude Code | A written report answering the order-action questions below |
| 32 | Paper engine: traps, extra crew, send part home, candle replay, with unit tests | Claude Code | Tests pass, `/debug` runs all three as numbers |
| 33 | Live engine: the same three on Phoenix | Claude Code, Oghenekparobor | One small live trap fills or is picked up, one live add, one live part close |
| 34 | Scene and HUD: trap sprite and states, crew count by leverage band, part-home carriers, the three buttons, Summary lines | Claude Code | Each action plays correctly in Paper |

**The World**

| # | Step | Owner | Done when |
| --- | --- | --- | --- |
| 35 | World data spike: a script that reads 6 hours of fills, resolves traders, reads their positions, and prints counts, time taken, and number of Helius calls | Claude Code | A list of at least 24 real open positions, or a precise reason it cannot be built |
| 36 | World service: cron, Upstash store, `/api/world`. World lite first: 48 biggest positions | Claude Code, Oghenekparobor | The endpoint returns two pages of plots that match Phoenix |
| 37 | World map: plot sprites from `WorldPlot`, pan and scroll paging, sorts, filters, fog at the edge | Claude Code, Claude Design | The player can scroll through all plots and filter by good |
| 38 | Visit: read-only farm scene for another trader, position panel, record panel | Claude Code | Clicking a plot shows that trader's live farm and last 10 trades |
| 39 | Copy this harvest: prefilled Trip panel, comparison lines, warning line, `copiedFrom` tag | Claude Code | A paper copy and a live copy both open correctly |
| 40 | Favourites: star, list, 30-second checks, notices with Copy and Pack up buttons | Claude Code | Starring a trader survives a reload and a state change raises a notice |

**Town and boards**

| # | Step | Owner | Done when |
| --- | --- | --- | --- |
| 41 | Town: `TownStats` from history, buildings at home, practice town, town on a visit | Claude Code, Claude Design | The player's town matches their real history |
| 42 | Leaderboards: hourly job, three boards, notice board UI, full endless World in place of World lite | Claude Code | Boards show ranked traders and each row opens a farm |
| 43 | Redeploy, restrict keys, record the World walk for the demo | Oghenekparobor, Claude in chat | Public URL shows the World in Paper and Live |

**Order and dependencies**

- Steps 29, 31, 32, and 35 touch no scene code and can start at any time.
- Steps 30, 34, 37, and 38 draw on the farm scene, so they come after main-spec step 19.
- Steps 33 and 34 build on the add-ons fill receipts, so they come after add-ons step 25.
- Step 36 needs two new accounts set up by hand: Upstash, and a Vercel Cron setting. Click-by-click directions come with that step.
- Commit after every passed step.

## Open questions, risks, and cut order

**Order actions, answered by step 31**

- [ ] Can a limit order be placed from the SDK on the shared-margin account the game registers, or only on isolated subaccounts? The REST builders in the docs index are isolated only.
- [ ] Can a gutter and bell be attached to a trap in one transaction?
- [ ] Is a conditional order tied to a fixed size, so it must be resized after extra crew or a part close?
- [ ] Is there a reduce-only flag for the part close? The docs index does not mention one.
- [ ] What fee does a resting order pay compared with a market order?

**The World, answered by step 35**

- [ ] Is the signing wallet of a fill transaction reliably the trader's own wallet?
- [ ] How many distinct traders and open positions does 6 hours of fills produce on each market?
- [ ] How many Helius calls does one discovery run cost, and does it fit the free plan?
- [ ] Does Phoenix rate-limit the fills and positions endpoints at the volume the crawler needs?
- [ ] Do Phoenix builder codes let the game mark which trades came through Bazaar, for the badge?

**Risks**

| Risk | Effect | Response |
| --- | --- | --- |
| All of this does not fit before 8 December | Half-built features in the demo | Follow the priority table in the Summary and the cut order below |
| Fill signer is not the trader | The World shows the wrong wallets | Step 35 checks it first. If it fails, limit the World to wallets that traded through Bazaar |
| The map fills with bots | The World looks lifeless or frantic | Hide positions under 5 minutes old, and let the player sort by Best run |
| Copying is read as advice | Players blame the game for losses | The warning line on every copy, wash-aways on every record, Paper as the default |
| A first backend | New accounts, new failure points | Read-only, no keys for funds, and the game still trades if the World is down |
| Limit orders unavailable on the shared account | No traps in Live | Traps stay Paper-only and are labelled so, until the account type question is settled |
| Town rewards the wrong behaviour | Players overtrade | No building grows from volume, trade count, or leverage |

**Cut order if time runs short**

1. Leaderboards (step 42).
2. Town (step 41).
3. Favourites notices. Keep the star and the list.
4. Traps in Live. Keep them in Paper.
5. Crowded row scene. Keep the Trip panel line.
6. The endless World. Keep World lite at two pages.
7. Extra crew and send part home.

Never cut from this spec once started: the warning line on a copy, the weather on every World plot, and the read-only rule for the World module.

## Sources

- [Bazaar: implementation spec](https://claude.ai/artifact/FPsr3nM5x63A7jEyFDEq3q) (main spec)
- [Bazaar add-ons spec: rent, toll, bandits, sandbags](https://claude.ai/artifact/XR7pbZU5JEz4YBZTHaaukc)
- [Phoenix docs index](https://docs.phoenix.trade/llms.txt)
- [Phoenix API: Get market fills](https://docs.phoenix.trade/api/exchange/get-market-fills.md)
- [Phoenix API: Get latest market stats by symbol](https://docs.phoenix.trade/api/exchange/get-latest-market-stats-by-symbol.md)
- [Phoenix docs: Accounts, cross and isolated](https://docs.phoenix.trade/phoenix/collateral-and-accounts/accounts.md)
- [Phoenix docs: Builder codes overview](https://docs.phoenix.trade/builder-codes.md)
- [Rise SDK repository and TypeScript examples](https://github.com/Ellipsis-Labs/rise-public)
