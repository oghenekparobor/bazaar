# Bazaar update: five farms, any asset, isolated trades

Dec 4, 2026 · @Oghenekparobor

## Summary

This update improves Bazaar in four ways. It grows from three farms to five. The player can put any asset Phoenix lists behind any farm. All five farms can trade at the same time, each with its own coins, so one farm burning down never touches another. Crew sizes follow each asset's own leverage limit.

| Change | Before | Now |
| --- | --- | --- |
| Farms | Three: gold mine, tree lot, cattle pen | Five: gold mine, cattle pen, tree lot, fishery, oil rig |
| Asset behind a farm | Fixed: SOL, BTC, ETH | A default for each farm, and the player can change it to any Phoenix market |
| Trades at once | One | Up to five, one per farm |
| Coins | One trade, one pile | Each farm has its own pile. A burn-down loses that pile only |
| Leverage | 1x, 5x, 20x for every asset | Three crew sizes worked out from each asset's own maximum |

**What it builds on and updates**

- [Bazaar: implementation spec](https://claude.ai/artifact/FPsr3nM5x63A7jEyFDEq3q) (main): the number of farms, the fixed goods, the "one open position at a time" limit, the crew table, and the scene layout.
- [Bazaar expansion spec](https://claude.ai/artifact/Gim7ntGxND8cwEbVX8Ffgv): crew bands, the one-trap rule, and the World's farm pictures and filters.
- [Bazaar correction](https://claude.ai/artifact/5mz1RCKScH54bpxuaiZDUb) (correction 1): nothing is reversed. Bears, bulls, fire, fences, the toll troll, and rain all stand, and now apply to each farm separately.
- [Town hall and Privy](https://claude.ai/artifact/3PmtC6EAgz1vAUF69aiMZC), [revenue](https://claude.ai/artifact/Mjo5YahVcDkMfd7CKwuJ7m), and [analytics](https://claude.ai/artifact/HgiJxBjKmQ9MQxN8pNTgvx) specs: small changes, listed near the end.
- **Precedence:** where an earlier document speaks of three farms, fixed goods, one trade at a time, or fixed leverage, this update is the current design. In the repo, save it as `SPEC-UPDATE-1.md`.

**What stays exactly as it was**

- Every formula. Profit, liquidation price, and danger are already worked out per trade from that trade's own coins, which is what isolated means.
- Every picture's job: bears are danger, bulls are the stop loss, the troll is the fee, bandits are slippage, the rent collector is funding, wind is volatility, rain is liquidity.
- Paper and Live, the builder fee, one-tap rules, and everything about custody.

**One thing added for player safety.** Some Phoenix markets allow far more leverage than a beginner should be handed. The game caps the largest crew at 20x on every asset. This is stated in the leverage section and is easy to lift if wanted.

## The five farms

Each farm is a place with a fixed picture. The asset it trades is written on its sign.

| Farm | Default asset | Crew does | Produce on the pile | When worked, it |
| --- | --- | --- | --- | --- |
| Gold mine | SOL | Mines | Gold nuggets | Refills its vein |
| Cattle pen | ETH | Butchers | Meat cuts | Restocks |
| Tree lot | BTC | Cuts trees | Logs | Regrows |
| Fishery | Zcash, if Phoenix lists it | Hauls nets | Fish crates | Restocks the pond |
| Oil rig | NVDA | Pumps | Oil barrels | Keeps flowing |

- **The sign is the truth.** Every farm has a sign reading its picture and its asset, for example `Oil rig: NVDA`. The ticker is the largest text on the sign.
- **The picture means the place, not the asset.** Once a player can move assets, a gold mine does not mean SOL. It means "my first farm", and its sign says what it trades.
- **Zcash is not confirmed.** The crypto market list did not load when Phoenix's docs were read. Step D1 reads the live list. If Zcash is absent, the fishery's default is the largest crypto market that is not SOL, BTC, or ETH.

**Layout**

- **Farms:** five in an arc across the top and left of the scene.
- **Forest and hills:** along the top right edge, as in correction 1, now with one attack path to each farm.
- **Stations:** one bull station beside each farm, on the forest side.
- **Market square:** in the centre, with five counters in place of one sales desk. Each farm has its own counter, its own buyer queue, and its own cash stack, matched to the farm by colour and a small sign.
- **Home, toll gate, watchtower, Town hall:** where they were. All five crews pass the same gate and pay the same troll.

**Why five counters.** The buyer queue shows one asset's price, and the cash stack shows one trade's money. With five trades open there are five prices and five results, so each needs its own.

**New sprites**

| Sprite | States |
| --- | --- |
| Fishery | Idle, being worked, restocking, singed, burning, ash |
| Oil rig | Idle, pumping, singed, burning, ash |
| Fish crates, oil barrels | Three pile sizes each |
| Worker | Hauling nets, pumping, added to the existing poses |
| Market counter | Five, colour-matched, each with a queue spot and a cash stack spot |
| Farm sign | Picture name, ticker, and a small Change button |
| Closed farm | A lantern and shutter overlay, for markets with closing hours |

## Changing the asset behind a farm

A player can put any market Phoenix lists behind any of their five farms. The farm keeps its picture and gets a new sign.

**Rules**

| Rule | Why |
| --- | --- |
| Any asset on any farm | The picture is the place, the sign is the asset |
| Only when the farm is idle | No change while a trade or a trap is open on that farm |
| One asset, one farm | Phoenix holds one position per market in an account, so the same asset cannot work two farms |
| Free and instant | Changing a sign costs nothing and sends nothing to the exchange |
| Saved for the player | The layout is kept on the device for that wallet, and separately for Paper |
| Reset to defaults | One button puts SOL, ETH, BTC, the fishery default, and NVDA back |

**How it works**

1. The player presses Change on a farm's sign.
2. A picker opens, listing every market that is currently tradable on Phoenix.
3. The player picks one. The sign updates, the counter in the market square updates, and the farm's price, wind, and rain now follow the new asset.

**The picker**

| Shown for each market | Source |
| --- | --- |
| Ticker and name | Phoenix market list |
| Type: crypto, stock, ETF, commodity, FX | Phoenix market list |
| Live price and change today | Phoenix market stats |
| Largest crew allowed | The asset's maximum leverage, capped at 20x |
| Open or closed now | Phoenix market calendar, for markets that have hours |
| Wind and rain | As in the expansion spec and correction 1 |

- **Grouped by type,** with a search box. Crypto first, since it never closes.
- **Assets already on another farm** are greyed out with a note such as `On your cattle pen`.
- **Read live.** The list comes from Phoenix each time the picker opens, so new markets appear without a game update.
- **Left out of the picker for now:** pre-IPO markets. Phoenix prices and closes those under their own rules, which the game does not yet draw.

**Two names worth knowing about**

- Phoenix lists real gold and real oil as commodity markets. A player can put real gold on the gold mine, or leave SOL there. The sign always says which.
- Nothing stops a player putting oil on the fishery. The game does not police matching names.

## Five trades at once, isolated

Every farm can have its own trade running, and every trade has its own coins. A burn-down on one farm takes that farm's coins and nothing else.

**Where coins are**

| Place | What it is | On Phoenix |
| --- | --- | --- |
| Coins at home | USDC in the player's wallet | The wallet |
| Coins at market | USDC deposited and not yet loaded on a farm | The main trading account |
| Coins on a farm | USDC backing that farm's trade | That farm's own isolated account |

- **Opening a trade** moves the chosen coins from coins at market onto that farm.
- **Closing a trade** moves the farm's coins, plus or minus the result, back to coins at market.
- **Build fence** adds coins to one farm only.
- **Burned down:** that farm's coins are gone. Coins at market and the other four farms are untouched.
- **It is always USDC.** There is one currency and up to five piles.

**What is now per farm**

| Piece | Before | Now |
| --- | --- | --- |
| Trade | One in the game | One per farm, up to five |
| Trap | One in the game | One per farm, when that farm has no trade |
| Bears and fire | One attack | Each farm has its own attack path and its own danger |
| Bull station | Beside the active farm | Beside every farm, staffed only where a stop loss is set |
| Bell, fence | For the active trade | For each farm's trade |
| Buyer queue, cash stack | At the sales desk | At that farm's counter |
| Wind, rain | For the active or selected farm | For each farm's own asset |
| Rent collector | Visits the desk | Visits each working counter in turn |
| Toll troll, bandits | At the gate, per fill | Unchanged. One gate, charged on every fill from any farm |

**HUD**

- **Farm strip:** five chips along the bottom, one per farm. Each shows the picture, the ticker, and its state in a few words: `Idle`, `Working +3.20`, `Bears prowling`, `Ablaze`, `Closed`, `Trap set`.
- **Selecting a farm,** by its chip or by clicking it in the scene, opens that farm's panel with its numbers and its buttons: Station bulls, Bell, Build fence, Send extra crew, Send part home, Pack up.
- **Top bar:** coins at home, coins at market, and the net result across all working farms.
- **A farm in danger pulls focus.** Its chip turns amber at attacking and red at ablaze, wherever the player is looking.

**Rules**

- **One trade and one trap per farm.** Five farms means at most five trades.
- **Danger is never pooled.** No farm's bears can cross to another farm.
- **Pack up all** is offered in the top bar when two or more farms are working. It closes each trade in turn, and each close passes the toll gate as usual.
- **Paper mode behaves the same way.** Its formulas already treat each trade's coins separately.

**How Live does it**

- Each farm maps to its own isolated subaccount under the player's wallet. Phoenix's docs state that an isolated subaccount holds a single position.
- Phoenix provides order builders made for isolated trades, including versions with a liquidation estimate and with attached stop loss and take profit.
- Step U1 confirms how coins move into and out of an isolated subaccount, and how many wallet approvals that takes.

## Leverage by asset

Crew sizes are worked out from each asset's own maximum leverage, read live from Phoenix. The player still chooses 1, 2, or 3 workers.

```
assetMax   = the market's maximum leverage, from Phoenix
gameMax    = min(assetMax, 20)
1 worker   = 1x
2 workers  = max(2, round(gameMax / 4))
3 workers  = gameMax
```

| Asset maximum on Phoenix | Examples from Phoenix's docs | 1 worker | 2 workers | 3 workers |
| --- | --- | --- | --- | --- |
| 100x | USDJPY, GBPUSD, EURUSD | 1x | 5x | 20x |
| 25x | GOLD, SILVER | 1x | 5x | 20x |
| 20x | NVDA, AAPL, TSLA, QQQ, SPY, WTIOIL | 1x | 5x | 20x |
| 15x | MU, SNDK | 1x | 4x | 15x |
| 10x | AMD, COIN, NFLX, PLTR, TSM | 1x | 3x | 10x |
| 5x | CSCO, KLAC, TXN | 1x | 2x | 5x |

- **The Trip panel shows the leverage beside each crew size,** for example `3 workers (10x)`, so the same crew is never mistaken for the same risk on a different asset.
- **The picker shows the largest crew** each asset allows, before the player commits a farm to it.
- **Crypto maximums** are read from the live market list. They were not in the pages read for this document.

**The 20x ceiling**

- Phoenix allows up to 100x on FX. At 100x a move of under 1% burns a farm down.
- The game caps the largest crew at 20x on every asset. It is one constant, `MAX_GAME_LEVERAGE`, and can be raised.
- This is a choice made for player safety, added in this update. It was not asked for.

**Worker count while a trade runs**

Extra crew and fences change a trade's leverage mid-trade. The number of workers drawn follows leverage as a share of that asset's `gameMax`:

```
share    = leverage / gameMax
workers  = share < 0.15 ? 1 : share <= 0.5 ? 2 : 3
```

For an asset with a 20x maximum this gives the same bands as before: under 3x is 1 worker, 3x to 10x is 2, over 10x is 3.

**If Phoenix lowers a market's maximum** while a farm is assigned to it, new trades use the new limit. A trade already open is not touched by the game.

## Stocks, commodities, and FX

Opening the game to every Phoenix market brings in assets that do not behave like crypto. The differences below are from Phoenix's page on real-world asset markets.

| Difference | What Phoenix's docs say | In the game |
| --- | --- | --- |
| They have closing hours | Price is held inside a closed-period bound while the outside market is shut: 5% for the largest stocks, ETFs, and oil, 4% for gold and silver, 1% for FX | The farm shows a lantern and a `Closed` tag, and its sign reads `Prices held within 5% until the market reopens` |
| Leverage varies | From 5x to 100x by market | The crew table in the previous section |
| Fees can differ | FX markets charge a tenth of the base rates | The toll is read per market, never assumed |
| Reopening can gap | Not stated, but a bounded price can jump when the bound lifts | The Trip panel warns once when opening a trade on a closed farm |

**Closed farms**

- **A farm is closed when its asset's outside market is shut.** Phoenix publishes a calendar and the time of the next change.
- **The sign counts down:** `Reopens in 5h 20m`.
- **Whether a trade can be opened or closed while the market is shut is not stated** in the page that was read. Step U1 settles it. Until then the spec assumes trading continues inside the bound, and the game shows whatever Phoenix allows.
- **Bears do not sleep.** If price moves against a trade inside the bound, the attack is drawn as normal.
- **Bulls and bells stay on guard** through closed hours, since they sit on the exchange.
- **Crypto farms never close.**

**In the picker**

- Each market that has hours shows `Open` or `Closed` and its next change.
- A one-line note sits at the top of the stocks group: `Stocks keep hours. Outside them, prices are held within a set range.`

**Paper mode** applies the same closed state and the same bound, so practice on a stock behaves as Live would.

## The World, copying, and records

Pictures are personal now. Two players can both have an oil rig and trade different things on it. So wherever one player sees another's trades, the ticker carries the meaning and the picture is only decoration.

**The World**

- **A plot is one trader,** shown as a small settlement with one farm for each open trade, up to five drawn.
- **Farm pictures in the World carry no meaning.** A trader's trades are drawn on the five pictures in a fixed order, largest trade first. Each has a sign with the ticker.
- **What is read at a glance stays the same:** produce or IOU crates, number of workers, bears or none, cash stack green or red.
- **Filters and sorts use assets, not pictures:** by type (crypto, stocks, ETFs, commodities, FX) and by ticker.
- **A trader with more than five trades** shows the five largest, with `+3 more` on the settlement's sign.

**Visiting**

- The visit shows that trader's settlement with every open trade, each farm running its own queue, cash stack, and bears.
- The record panel is unchanged.

**Copy this harvest**

1. The player picks one trade on the visited settlement and presses Copy.
2. If the player already has that asset on a farm and the farm is idle, the Trip panel opens on that farm.
3. If not, the game asks which idle farm to use and changes that farm's sign to the asset.
4. If no farm is idle, the game says so and nothing is changed.
5. From there it is the normal Trip panel: the player's own coins, crew, bulls, and bell.

**Town hall**

- The Farm column shows the ticker first and the picture second, for example `NVDA (oil rig)`.
- A trade keeps the picture it was made on, even if the farm's asset is changed later.
- The Coins tab gains two kinds of row: coins loaded onto a farm, and coins returned from a farm.
- The Now tab lists every open trade, one block per farm.

**Town and leaderboards** are unaffected. They count results, not farms.

## Engine and interface changes

Two ideas that were one are now separate: the farm, which is a place in the game, and the symbol, which is a market on Phoenix. Everything the engine does is now addressed to a farm.

```ts
// replaces the old Good type
export type FarmId = "goldMine" | "cattlePen" | "treeLot" | "fishery" | "oilRig";
export type MarketSymbol = string;                    // as Phoenix names it
export type AssetClass = "crypto" | "equity" | "etf" | "commodity" | "fx";

export interface MarketInfo {
  symbol: MarketSymbol;
  name: string;
  assetClass: AssetClass;
  maxLeverage: number;                                // Phoenix's own maximum
  takerFeeRate: number; makerFeeRate: number;
  minOrderSize: number;
  hasHours: boolean;
  isOpen: boolean;
  nextChangeAt: number | null;                        // ms, when it next opens or closes
  closedBoundPct: number | null;
}

export interface FarmAssignment { farm: FarmId; symbol: MarketSymbol }

// Position and Trap gain
farm: FarmId;
symbol: MarketSymbol;                                 // replaces good

// EngineState: one slot per farm, replacing the single position and trap
positions: Record<FarmId, Position | null>;
traps: Record<FarmId, Trap | null>;
assignments: Record<FarmId, MarketSymbol>;
lastFill: FillReceipt | null;                         // FillReceipt gains farm and symbol

// TradingEngine: every action names its farm
open(farm: FarmId, params: OpenParams): Promise<void>;
close(farm: FarmId, expectedPrice: number): Promise<void>;
setStopLoss(farm: FarmId, price: number | null): Promise<void>;
setBell(farm: FarmId, price: number | null): Promise<void>;
addMargin(farm: FarmId, usdc: number): Promise<void>;
setTrap(farm: FarmId, params: TrapParams): Promise<void>;
pickUpTrap(farm: FarmId): Promise<void>;
sendExtraCrew(farm: FarmId, addSize: number, expectedPrice: number): Promise<void>;
sendPartHome(farm: FarmId, share: number, expectedPrice: number): Promise<void>;
assign(farm: FarmId, symbol: MarketSymbol): Promise<void>;   // rejects unless the farm is idle

// PriceFeed: keyed by symbol, plus the market list
listMarkets(): Promise<MarketInfo[]>;
subscribe(symbol: MarketSymbol, listener: (t: PriceTick) => void): () => void;

// math.ts
export function crewLeverage(maxLeverage: number): { one: 1; two: number; three: number };
export function workersFor(leverage: number, maxLeverage: number): 1 | 2 | 3;
```

**Rules**

- **`OpenParams` no longer carries the asset.** The farm's assignment decides it.
- **`open` rejects** when the farm already has a trade, when the farm's market is not tradable, or when the leverage asked for is above `min(maxLeverage, 20)`.
- **`assign` rejects** when the farm has a trade or trap, or when the symbol is already on another farm.
- **Paper engine:** holds up to five positions, each with its own margin. Its formulas do not change.
- **Live engine:** each farm uses its own isolated subaccount, numbered by farm. Coins move from the main account into that subaccount on open and back on close.
- **Price feed:** subscribes only to the five assigned symbols, plus whatever the picker is showing while it is open.
- **Saved Paper state** from the three-farm version loads through a migration: SOL, BTC, and ETH trades land on the gold mine, tree lot, and cattle pen.
- **Layer rule from correction 1 stands.** `FarmId` values are place names used as identifiers. Engines never mention bears, bulls, or produce.

## What this updates, document by document

Read each section of the earlier documents with these updates applied. Sections not listed are unaffected.

**Main spec**

| Section | Update |
| --- | --- |
| Summary, Scope | Three farms become five. "SOL is a gold mine, BTC is a tree lot, ETH is a cattle pen" becomes the defaults table in this document, with assets changeable |
| Scope, Hard limits | "One open position at a time" becomes "one trade per farm, up to five at once, each with its own coins" |
| Scope, crew sizes | "1x, 5x, 20x" becomes the crew formula in this document |
| Player flow | "Pick a farm" stays. A step is added before it for players who want to change a farm's asset |
| Game mapping | The market row reads "the asset on the farm's sign". Buyer queue and cash stack are per farm, at that farm's counter |
| Trading interface | Replaced by the Engine and interface changes section here |
| Paper engine | Holds five positions. The worked example is unchanged |
| Live engine | Uses isolated subaccounts, one per farm, in place of the shared account |
| Scene and UI | Five farms, five stations, five counters, the farm strip, the sign and picker |

**Add-ons spec**

| Section | Update |
| --- | --- |
| Gate toll | The fee rate is read for each market. It is not the same for every asset |
| Fences, as renamed by correction 1 | Coins are added to one farm's pile. The shared-account note no longer applies, because every trade is isolated |
| Rent collector | Visits each working counter. Funding is per trade |

**Expansion spec**

| Section | Update |
| --- | --- |
| Crew size and extra crew | Worker bands use the asset's own maximum, as in the leverage section here |
| Traps | One per farm, in place of one in the game |
| Wind, rain, stampede, crowded row | Per farm, for that farm's asset |
| The World | A plot is a trader's settlement. Pictures carry no meaning, tickers do. Filters are by asset type and ticker |
| Copy this harvest | The five-step flow in this document |

**Correction 1**

| Section | Update |
| --- | --- |
| Bear attack, Bull station, Fences | All unchanged in meaning, and now run separately for each farm |
| Scene and sprites | Fishery and oil rig get the same singed, burning, and ash states as the other farms |

**Town hall and Privy spec**

| Section | Update |
| --- | --- |
| Records | The Farm column shows ticker and picture. The Now tab lists every open trade. The Coins tab shows coins moving on and off farms |
| One-tap safety | The big-action limit applies to each action. A new limit is added: `Coins at risk across all farms`, shown in the top bar |

**Revenue spec**

| Section | Update |
| --- | --- |
| The rate | The builder fee is one rate for every market. On FX, where Phoenix's own fee is a tenth of normal, 2 basis points is several times the exchange's fee. The toll's two lines make this visible to the player |
| Paper fallback rates | Read per market from the live list |

**Analytics spec**

| Section | Update |
| --- | --- |
| Database | In `fills` and `trades`, the `good` column becomes `symbol` with no fixed list, and `farm` and `asset_class` columns are added |
| Admin page | The breakdown by farm becomes a breakdown by asset type and by ticker |

## Build steps

Seven steps, numbered U1 to U7. They fold into the farm scene work instead of following it, so nothing is built for three farms and then rebuilt for five.

| # | Step | Owner | Done when |
| --- | --- | --- | --- |
| U1 | Phoenix facts, no code changed. Report: the fields of the live market list, whether Zcash is listed, how an isolated subaccount is created and funded, how coins return from it, how many approvals an isolated open and close take, whether stop loss and take profit attach to isolated trades, what is allowed while a stock market is closed, and whether maximum leverage changes with position size | Claude Code | A written report answering every open question below |
| U2 | Types and maths: `FarmId`, `MarketSymbol`, `MarketInfo`, `crewLeverage`, `workersFor`, the symbol-keyed price feed, `listMarkets`, with unit tests from the worked examples | Claude Code | Tests pass, and `/debug` lists Phoenix's live markets with their crew sizes |
| U3 | Paper engine for five farms: positions, traps, and assignments per farm, closed hours and the price bound, the state migration | Claude Code | Five paper trades run at once on `/debug`, and liquidating one leaves the other four and coins at market unchanged |
| U4 | Live engine with isolated trades: a subaccount per farm, coins on and off, every action addressed to a farm | Claude Code, Oghenekparobor | Two small Live trades run at once on two farms, each with its own liquidation price, and closing one returns only its coins |
| U5 | Design: fishery and oil rig with all states, fish crates and oil barrels, five counters, the farm sign, the closed overlay, the farm strip, the picker | Claude Design | Scene mock with five farms and the picker, and sprite files delivered |
| U6 | Scene and HUD: five farms and stations, five attack paths, five counters, the farm strip, farm selection, Pack up all | Claude Code | Two paper trades show two separate bear attacks, and one burning down leaves the other working |
| U7 | Assets: the sign's Change button, the picker, assignment rules and saving, closed farms, crew sizes by asset in the Trip panel, the World and Town hall updates | Claude Code | The oil rig can be changed from NVDA to AAPL when idle, is refused when working, and a 10x stock offers `3 workers (10x)` |

**How this merges with work already planned**

| Planned step | What changes |
| --- | --- |
| C1, rename to trading words (correction 1) | Do U2's type changes in the same pass, so names are changed once |
| C2, design for bears, bulls, fire (correction 1) | Send as one brief together with U5 |
| C3 and C4, mapping and scene for bears and bulls | Build for five farms from the start, as U6 |
| Main step 19, farm scene swap | Becomes U6 |
| Add-ons steps 24 and 25, fees in Paper and Live | Read fee rates per market, as in U2 |

**Order**

1. U1 first. Its answers on isolated subaccounts decide how U4 is written.
2. C1 together with U2.
3. U3, then U5 and U6 side by side.
4. U4, then U7.

**If only part fits before the deadline**

1. Five farms with the five default assets, all tradable at once in Paper, each with its own bears. That is U2, U3, U5, and U6.
2. U7 limited to the oil rig's stock list, so the demo can show NVDA changed to AAPL.
3. U4. If isolated trades in Live are not working in time, Live stays at one trade at a time on the existing account, and the game says so.

## Worked examples, open questions, and risks

**Unit tests to add**

| Case | Expected |
| --- | --- |
| `crewLeverage(20)` | 1, 5, 20 |
| `crewLeverage(100)` | 1, 5, 20, because of the 20x ceiling |
| `crewLeverage(25)` | 1, 5, 20 |
| `crewLeverage(15)` | 1, 4, 15 |
| `crewLeverage(10)` | 1, 3, 10 |
| `crewLeverage(5)` | 1, 2, 5 |
| `workersFor(2, 20)`, `workersFor(5, 20)`, `workersFor(12, 20)` | 1, 2, 3 |
| `workersFor(1, 10)`, `workersFor(3, 10)`, `workersFor(8, 10)` | 1, 2, 3 |
| `assign` on a farm with a trade open | Rejected |
| `assign` of a symbol already on another farm | Rejected |
| `open` at 20x on a 10x asset | Rejected |

**Isolation, as a Paper test.** Coins at market 500. Open the gold mine with 100 coins and the oil rig with 100 coins.

| Moment | Coins at market | Gold mine | Oil rig |
| --- | --- | --- | --- |
| Before | 500 | Idle | Idle |
| Both open, tolls aside | 300 | 100 loaded | 100 loaded |
| Gold mine burns down | 300 | Ash, 0 | 100 loaded, unchanged danger |
| Oil rig packed up at +20 | 420 | Ash until dismissed | Idle |

**Open questions, answered by step U1**

- [ ] Is Zcash listed on Phoenix, and under what symbol?
- [ ] Does Bazaar's silent account setup also allow isolated subaccounts, or does each need its own setup step?
- [ ] Can coins move into an isolated subaccount and the trade open in one transaction, with one approval?
- [ ] Do stop loss and take profit orders work on isolated trades the same way as on the shared account?
- [ ] While a stock market is closed, can a trade be opened, closed, or only held?
- [ ] Does a market's maximum leverage fall as position size grows?
- [ ] Do stocks, commodities, and FX carry funding and fees on the same schedule as crypto?
- [ ] Is there a cost, such as account rent, for each isolated subaccount?

**Risks**

| Risk | Effect | Response |
| --- | --- | --- |
| Isolated trades use a different order path from the one already built | The Live engine needs real rework | U1 before any code, and the fallback of one trade at a time in Live |
| Five leveraged trades at once | A beginner can lose on five fronts | Each farm's coins are separate, a new `Coins at risk` figure is always in view, and the 20x ceiling holds |
| Small markets are thin | Large slippage on little-traded stocks | Rain already shows it in the picker and on the farm before the trade |
| Closed hours surprise a player | A trade cannot be exited when expected, or reopens at a gap | The closed tag, the countdown, and one warning on opening |
| A gold mine that trades SOL beside a real gold market | Confusion for traders | The ticker is the largest text on every sign |
| More scene to draw | The design pass grows by two farms and five counters | Reuse one farm template with different produce |
| More approvals for own-wallet players | Each open may need coins moved first | Bundle into one transaction where Phoenix allows. Privy players are unaffected |

**Cut order if time runs short**

1. FX and commodities in the picker. Keep crypto and stocks.
2. Pack up all.
3. The World's settlement view. Keep one plot per trade until later.
4. Asset changing on four of the farms. Keep it on the oil rig.

Keep in every version: separate coins per farm, the ticker on every sign, and crew sizes that follow the asset.

## Sources

- [Phoenix docs: Accounts, cross and isolated](https://docs.phoenix.trade/phoenix/collateral-and-accounts/accounts.md)
- [Phoenix docs: Real-world asset market specs](https://docs.phoenix.trade/phoenix/real-world-assets/market-specs.md)
- [Phoenix docs: Fees](https://docs.phoenix.trade/phoenix/matching-engine/fees.md)
- [Phoenix API: List markets](https://docs.phoenix.trade/api/exchange/list-markets.md)
- [Phoenix API: Market calendar](https://docs.phoenix.trade/api/exchange/get-market-calendar.md)
- [Phoenix API: Build isolated market order transaction](https://docs.phoenix.trade/api/trader/build-isolated-market-order-transaction.md)
- [Phoenix docs index](https://docs.phoenix.trade/llms.txt)

## Phoenix facts (U1, checked 4 Dec 2026)

Checked with the live market list and simulated mainnet transactions. Nothing was sent.

- **Markets:** `GET /v1/view/exchange/markets` lists 115 markets. Zcash is `ZEC` (10x). Some markets are isolated only.
- **Opening an isolated trade** takes one transaction and one approval: register the account (first time only), sync it, move the coins in, place the order. It is about 672 bytes, or 846 with the builder route. ETH, GOLD, NVDA, ZEC, kPEPE and EURUSD passed.
- **Closing** takes one transaction: a reduce-only order, then the coins go back to the trading balance. Phoenix also sweeps idle coins back by itself.
- **Stop loss and take profit** work on isolated accounts.
- **Rent in SOL:** about 0.0023 to 0.0028 for each isolated account, and about 0.0057 for its stop loss and take profit account.
- **Leverage:** the exact maximum is refused, because fees need room (error 0x5001). It also falls as the size grows.
- **Closed hours:** trading goes on, and the price stays within 1 / maximum leverage of the last outside price. `commodityMetadata.isAfterHours` says a market is closed; `metadata.calendar.nextMarketTransitionUtc` says when that changes (FX has none).
- **Fees:** FX fees are a tenth of the others.
- **Earnings dates** are in the market list as `metadata.earningsDates`.

Farm accounts: gold mine 91, tree lot 92, cattle pen 93. Trades from before this update stay on account 0 and can still be managed.
