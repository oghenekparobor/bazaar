# Bazaar spec: Town hall and one-tap trading with Privy

Dec 3, 2026 · @Oghenekparobor

## Summary

This spec adds two things to Bazaar. The Town hall is one building that holds every record of the player's trading: open position, orders, closed trades, costs, deposits, and liquidations. The Privy wallet is a second way to connect, offered on the connect screen as the choice for one-tap trades, with no wallet popup on each action.

| Part | What the player gets | What it rests on |
| --- | --- | --- |
| Town hall | Every trade, order, cost, and coin movement in one place, with filters and export | Phoenix public history for the wallet in Live, a local ledger in Paper |
| Privy wallet | Sign in with email or Google, get a wallet made for them, trade with one tap | Privy embedded Solana wallets with wallet prompts switched off |

**How the documents fit**

- [Bazaar: implementation spec](https://claude.ai/artifact/FPsr3nM5x63A7jEyFDEq3q) (main): the farm scene, engines, steps 1 to 22.
- [Bazaar add-ons spec](https://claude.ai/artifact/XR7pbZU5JEz4YBZTHaaukc): troll, bandits, rent collector, added margin, steps 23 to 28.
- [Bazaar expansion spec](https://claude.ai/artifact/Gim7ntGxND8cwEbVX8Ffgv): weather, order actions, the World, town, leaderboards, steps 29 to 43.
- [Bazaar correction](https://claude.ai/artifact/5mz1RCKScH54bpxuaiZDUb): bears, fire, bull station, fences, toll troll, rain as liquidity. Its wording is used throughout this document.
- **This spec:** Town hall and Privy, steps 44 to 52. In the repo, save it as `SPEC-TOWNHALL-PRIVY.md`.

**What this changes in the other documents**

1. **Privy leaves the main spec's cut list.** "Privy or other embedded wallets for one-tap trades" is now specified here.
2. **The connect button opens a choice,** not the wallet list directly: use my own wallet, or use a Privy wallet for one-tap trades.
3. **The Live engine stops talking to the wallet connector directly.** It talks to a small wallet interface that either kind of wallet implements. No trading logic changes.
4. **The town gains a seventh building.** The expansion spec's six buildings show totals. The Town hall holds the records those totals are counted from.
5. **The Summary panel becomes one row of the Town hall.** Same fields, same wording, so a receipt and the ledger never disagree.
6. **"No automatic copying" still stands.** One-tap removes the popup, not the tap. The game never places a trade the player did not press a button for.

**Where this sits against the 8 December deadline**

- One-tap trading changes how the game feels more than any other single feature, because wallet popups are what break the illusion of a game. Steps 48 to 50 are worth doing straight after the farm scene and bears.
- A minimal Town hall, the Trades tab alone, is small and makes a strong closing shot for a demo. The other tabs can follow.

## Town hall

The Town hall is the largest building in the player's town. It keeps the complete record of everything the connected wallet has done, and it is the one place in the game that looks like a ledger instead of a scene.

- **Where:** the centre of the home corner, behind the hut and vault. It is there from the first visit, before any other town building is earned.
- **Opening it:** click the building, or the Records button in the HUD. It opens as a full-screen panel over the scene, and the scene keeps running underneath.
- **Whose records:** only the connected wallet's own. Other traders' public records are seen by visiting their farm in the World, as the expansion spec describes.
- **Paper and Live are separate books.** The header always says which book is open. A switch at the top changes book without changing the trading mode.
- **It never levels up and never judges.** The other town buildings turn the record into a picture. The Town hall only shows the record.
- **Job in the game's language:** the clerk writes down everything that passes the toll gate. Nothing can be added, edited, or removed by the player.
- **Empty state:** before the first trade, each tab shows one line saying what will appear there, for example `Your closed trades will be listed here.`
- **While a trade is open:** the Now tab updates every second, so the Town hall can be left open as a plain-numbers view of the trade.

## Town hall records

Seven tabs, each answering one question.

| Tab | Question it answers | One row is |
| --- | --- | --- |
| Now | What do I have open right now? | The open position, any trap, the bulls' line and bell, and balances |
| Trades | What trades have I made and how did each end? | One closed trade, from first fill to last |
| Orders | What did I ask the exchange to do? | One order: placed, filled, partly filled, or cancelled |
| Costs | What has trading cost me? | One fee, one funding payment, or one fill's slippage |
| Coins | Where did my coins go in and out? | One deposit, withdrawal, or fence (margin added) |
| Burn-downs | When was I liquidated? | One liquidation |
| Totals | How am I doing overall? | Not rows: a page of figures |

**Now**

- Open position: farm, side, crew and leverage, coins loaded, size, entry, mark, price result, tolls so far, rent so far, net result, burn-down price, distance to burn-down, time open, and `Copied from` when it was a copy.
- Bulls' line and bell: their prices, and whether they sit on the exchange or are watched by the browser.
- Trap: price, size, share filled, coins reserved.
- Balances: coins at home, coins at market, and SOL available for network fees.

**Trades**

| Column | Meaning |
| --- | --- |
| Opened, Closed | Date and time of the first and last fill |
| Farm, Side | Gold, lumber, or meat. Produce or IOU |
| Crew | Workers and the leverage at open |
| Coins loaded | Collateral at open, plus fences added |
| Entry, Exit | Average prices |
| Price result | Result from price alone, in USDC |
| Tolls, Rent, Bandits | Fees, funding paid or received, slippage |
| Net result | Price result minus tolls minus rent, in USDC and as a percent of coins loaded |
| Ending | Packed up, Bell rang, Bulls held the line, or Burned down |
| Copied from | Shortened address, when it was a copy |

- **Expanding a row** shows every fill inside that trade: the open, each extra crew, each part sent home, and the close. Each fill has its price, size, toll, bandit loss, and a link to the transaction on a Solana explorer.
- **Sorted newest first.** Net result is green or red, and a burned-down row is marked so it cannot be missed.

**Orders:** time, farm, kind (market, trap, bulls' line, bell), side, price, size, filled, state, and the transaction link.

**Costs**

- Three totals at the top for the chosen period: tolls, rent (paid minus received), and bandits.
- One line states their weight: `Costs took 18% of your price result this month.`
- Rows below, each tagged toll, rent, or bandits, with farm, time, and amount.

**Coins:** time, kind (loaded, taken home, fence built, liquidation), amount, and the balance afterwards.

**Burn-downs:** time, farm, side, crew, coins lost, and whether bulls were on guard. A row with bulls on guard is marked `Overrun`.

**Totals**

| Figure | For 7 days, 30 days, and all time |
| --- | --- |
| Net result | In USDC |
| Trades closed | Count |
| Trades that ended in profit | Count and share |
| Average net result per trade | In USDC |
| Best and worst trade | In USDC, each linking to its row |
| Total tolls, rent, and bandits | In USDC |
| Trades with bulls on guard | Share of all trades |
| Burn-downs | Count |
| Longest safe streak | Trades in a row without a burn-down |

These are the figures the town buildings and the leaderboards are drawn from.

**On every tab except Now and Totals**

- **Filters:** period (7 days, 30 days, all, custom), farm, side, and ending where it applies.
- **Export:** a button that downloads the rows currently shown as a CSV file.
- **Paging:** 25 rows at a time, loading more on scroll.

## Town hall data

In Live, the Town hall is read from Phoenix's public history for the wallet, so it needs no database and survives a cleared browser. In Paper, it is a ledger kept on the device.

| Tab | Live source on Phoenix | Paper source |
| --- | --- | --- |
| Now | [Trader state](https://docs.phoenix.trade/api/trader/get-trader-state.md) and [positions](https://docs.phoenix.trade/api/trader/list-user-positions.md) | Paper engine state |
| Trades | [Positions](https://docs.phoenix.trade/api/trader/list-user-positions.md), [position trades](https://docs.phoenix.trade/api/trader/get-position-trades.md), [trade history](https://docs.phoenix.trade/api/trader/get-trader-trade-history-v2.md) | Local ledger |
| Orders | [Order history](https://docs.phoenix.trade/api/trader/get-order-history-v2.md) | Local ledger |
| Costs | Fee on each fill in trade history, [funding history](https://docs.phoenix.trade/api/trader/get-trader-funding-history.md) | Local ledger |
| Coins | [Collateral history](https://docs.phoenix.trade/api/trader/get-trader-collateral-history-v2.md) | Local ledger |
| Burn-downs | [Liquidation history](https://docs.phoenix.trade/api/trader/get-user-liquidation-history.md) | Local ledger |
| Totals | [Trader PnL](https://docs.phoenix.trade/api/trader/get-trader-pnl.md), plus sums over the rows above | Sums over the local ledger |

These endpoints are listed in the [Phoenix docs index](https://docs.phoenix.trade/llms.txt). Their exact fields have not been read yet. Step 44 reads them before any code.

**What Phoenix cannot know, and where it is kept**

Some columns exist only because of the game. They are saved on the device as trade notes, keyed by the Phoenix position and wallet, and merged into the Live rows.

| Game-only field | Used for |
| --- | --- |
| Crew chosen at open | The Crew column |
| `copiedFrom` | The Copied from column |
| Ending as the game showed it | The Ending column, when Phoenix data alone cannot tell a manual close from a stop |
| Quoted price at each tap | The Bandits column |

- **Trades made outside Bazaar** on the same wallet still appear, because they are in Phoenix's history. They carry a `Made outside Bazaar` tag, and the game-only columns are blank.
- **A cleared browser** loses only the trade notes. Every figure that involves money is rebuilt from Phoenix.
- **Ending from Phoenix alone:** Phoenix's own history marks a fill as limit, market, liquidation, or take profit and stop loss, so burn-downs and stop or bell closes can be recognised without the notes.

**Rules**

- **Money figures come from Phoenix in Live, never from the game's own arithmetic.** Where a figure is computed, the row shows a `~`.
- **Loaded on open, not in the background.** The Town hall fetches when opened and when a tab is switched, then caches for 60 seconds.
- **Paper ledger:** stored on the device, wrapped in try and catch, capped at the most recent 500 trades.
- **Export:** the CSV button writes the rows on screen. For official records, the Town hall links to Phoenix's own [history export](https://docs.phoenix.trade/history-export.md), which provides trades, funding, and collateral as CSV files.
- **Read-only:** the records module can never sign or send anything.

## Connect screen

The connect button opens a choice between two ways to play Live. Each card says in one line what it is for.

| Card | Title | Line under it | What happens |
| --- | --- | --- | --- |
| 1 | Use my own wallet | `You approve each action in your wallet.` | The usual list: Phantom, Solflare, Jupiter, Backpack, and any other installed wallet |
| 2 | Privy wallet | `For one-tap trades. Sign in with email or Google.` | Privy sign-in, then a new Solana wallet is created for the player |

- **Under both cards:** `Either way, your funds stay under your control, and Bazaar never holds them.`
- **A small `How is this different?` link** opens a plain comparison, below.
- **Paper mode needs neither.** The connect screen only appears when the player switches to Live or presses Connect.
- **Returning players** skip the choice and reconnect the way they did last time. A Switch wallet option in the wallet menu brings the choice back.
- **HUD:** with a Privy wallet connected, the wallet button shows a lightning mark and `One-tap on`.

**The comparison the player sees**

|  | My own wallet | Privy wallet |
| --- | --- | --- |
| Sign in with | A wallet app or extension | Email or Google |
| Each trade | Approve in the wallet popup | One tap in the game |
| The wallet address | The one you already have | A new one, made for you |
| Funding | Already holds your coins | You send coins to it first |
| Who holds the key | You | You, through Privy. You can export it at any time |
| Best for | Funds you already keep in a wallet | Fast play with an amount you choose to bring |

## How one-tap works

A Privy wallet is an ordinary Solana wallet that lives inside the game instead of in an extension. One-tap means the game asks that wallet to sign without showing a confirmation window.

**What Privy provides, per its docs**

| Need | Privy feature | Source |
| --- | --- | --- |
| A wallet made at sign-in | `embeddedWallets.solana.createOnLogin: 'users-without-wallets'` | [Automatic wallet creation](https://docs.privy.io/basics/react/advanced/automatic-wallet-creation.md) |
| Signing with no popup | `embeddedWallets.showWalletUIs: false` in the provider, or per call in `uiOptions` | [Whitelabel](https://docs.privy.io/wallets/using-wallets/whitelabel) |
| Solana transactions | `useWallets` and `useSignAndSendTransaction` from `@privy-io/react-auth/solana` | [Migrating to 3.0](https://docs.privy.io/basics/react/advanced/migrating-to-3.0) |
| The player can leave with their key | `exportWallet`, shown in Privy's own window, which the app cannot read | [Wallet export](https://docs.privy.io/wallets/wallets/export) |
| Non-custodial | Privy states that neither Privy nor the app sees the private key | [User wallets](https://docs.privy.io/wallets/overview/solutions/user-wallets) |

The whitelabel page confirms the no-popup option for Solana message signing and sending. Step 50 proves it on the exact call the game uses before anything is built on it.

**The flow**

1. The player picks the Privy card and signs in with email or Google.
2. Privy creates a Solana wallet for them. The game shows its address.
3. The player funds it, as the next section describes.
4. On the first Load coins, the game sets up the Phoenix trading account for that address, exactly as it does for any wallet.
5. From then on, Start harvest, Pack up, Station bulls, Bell, Build fence, traps, extra crew, and part home each go through on one tap. The crew still waits at the toll gate while the transaction confirms, but nothing asks the player to approve.

**What does not change**

- **Phoenix sees a normal wallet.** The Privy wallet signs the same transactions any wallet would. No Phoenix feature is used that an external wallet does not use.
- **Every trade is still the player's own action.** One tap in the game is the approval. Nothing fires without a tap.
- **Paper mode is identical** for both kinds of player.

**Not used:** Phoenix has an endpoint that exchanges a Privy token for a Phoenix session. Its docs do not say which Privy app the token must come from, and the game needs no Phoenix session to trade, so this spec does not depend on it.

## Funding, withdrawing, and owning the Privy wallet

A new Privy wallet is empty. It needs USDC to trade with and a little SOL for network fees, and the player must always be able to get both back out.

**Putting coins in**

| Way | How it works | Approvals |
| --- | --- | --- |
| Receive | The game shows the wallet's address and a QR code. The player sends USDC and SOL from an exchange or another wallet | None in the game |
| Move from my wallet | The player connects their own wallet for a moment, and one transaction moves the USDC and SOL they choose into the Privy wallet | One, in their own wallet |
| Buy with a card | Privy's funding flow, only if it is available for the player's region and enabled for the app | Privy's own |

- **First-run guide:** straight after sign-in, a three-line checklist: wallet created, add USDC, add a little SOL for fees. Each line ticks itself when the balance arrives.
- **Fee SOL:** the HUD warns in amber when SOL falls under 0.01, and explains in one line that Solana needs it for every action.
- **Two balances, as before:** coins at home are USDC in the Privy wallet. Coins at market are USDC deposited on Phoenix.

**Taking coins out**

- **Send coins out:** from the wallet menu or the Town hall. The player pastes a Solana address or picks their connected own wallet, enters an amount, and confirms.
- **Always press and hold,** whatever the amount. The dialog shows the first and last six characters of the destination in large type.
- **Coins at market first come home.** If the amount is more than the wallet holds, the game offers to take coins home from Phoenix first, as its own step.

**Owning it**

- **Export my key** is in the wallet menu. It opens Privy's own window, where the player copies the private key and can import it into Phantom or any other wallet. The game never sees the key.
- **Sign-in is the way back in.** The wallet is reached through the player's email or Google sign-in. The game says so plainly: `If you lose access to this email, export your key first.`
- **One Privy wallet per sign-in.** Signing in with the same email on another device brings back the same wallet.
- **Separate record.** A Privy wallet has its own address, so it has its own Town hall, town, and favourites. A player who uses both kinds of wallet has two towns.

## Safety rules for one-tap

A wallet popup is annoying, and it is also the last moment a person has to change their mind. One-tap removes it, so the game has to put some of that care back. These rules apply only to the Privy wallet.

**What one tap is allowed to do**

| Action | With a Privy wallet |
| --- | --- |
| Start harvest, Pack up, Station bulls, Bell, Build fence, traps, extra crew, send part home | One tap, when under the big-action limit |
| Start harvest, traps, and extra crew over the big-action limit | Press and hold for one second |
| Load coins, Take coins home | One tap. They move coins between the player's own wallet and their own Phoenix account |
| Send coins out to another address | Always press and hold, with the address shown |
| Export my key | Privy's own window |
| The first Live action after signing in | The Live warning, once per session |

**Limits the player sets, with safe defaults**

| Setting | Default | What it does |
| --- | --- | --- |
| Big-action limit | 100 USDC of coins, or more than half the coins at market | Actions above it need press and hold |
| Idle pause | 30 minutes | After that long without a tap, one-tap pauses and the next action needs press and hold |
| Daily loss limit | Off | When today's net result falls below the chosen amount, one-tap turns off until the next day. Trading stays possible with press and hold |

- **Every button states its amount.** A one-tap button reads `Start harvest: 50 coins, 3 workers`, never just `Start`.
- **No double fire.** A button disables the instant it is pressed and stays disabled until the action confirms or fails.
- **Nothing fires without a tap.** No timers, no auto-copy, no automatic re-entry. A favourite's notice offers a Copy button and stops there.
- **Closing is never slowed down.** Pack up and Station bulls are one tap at any size, because they reduce risk. The big-action rule applies to actions that add risk or move coins out.
- **These are comfort, not security.** The limits run in the browser. They protect a player from a slip of the finger, not from someone who has taken over their sign-in.

**What the player is told, once, on the Privy card's details**

- This wallet is reached through your email or Google sign-in. Anyone who controls that sign-in controls the wallet.
- Bring only what you mean to trade with. Keep savings in your own wallet.
- You can export the key and leave at any time.
- One-tap makes trading faster. It does not make it safer.

## Architecture and interface additions

The Live engine gets one seam: a wallet interface. Both kinds of wallet sit behind it, and nothing else in the trading code knows which one is connected.

```
Scene and HUD
     |
  Game store  <----  records/ (Town hall, read-only)
     |
TradingEngine
     |
 PhoenixEngine
     |
 WalletSource  ----  ExternalWalletSource (wallet connector, popup per action)
               \---  PrivyWalletSource    (Privy embedded wallet, no popup)
```

```ts
// src/wallet/types.ts
export type WalletKind = "external" | "privy";

export interface WalletSource {
  kind: WalletKind;
  address: string;                                   // base58
  oneTap: boolean;                                   // true for privy
  signAndSend(tx: Uint8Array): Promise<string>;      // returns the signature
  signMessage(message: Uint8Array): Promise<Uint8Array>;
  disconnect(): Promise<void>;
}

// src/wallet/privy.ts, added for the Privy wallet only
exportKey(): Promise<void>;                          // opens Privy's own window
sendOut(to: string, usdc: number, sol: number): Promise<string>;

// src/records/types.ts
export type Ending = "packedUp" | "takeProfit" | "stopLoss" | "liquidated";
export interface FillRow {
  at: number; kind: "open" | "increase" | "partClose" | "close";
  price: number; size: number; feeUsdc: number; slippageUsdc: number | null;
  signature: string;
}
export interface TradeRow {
  id: string;                                        // Phoenix position id, or a local id in Paper
  good: Good; side: Side;
  openedAt: number; closedAt: number;
  leverageAtOpen: number | null; workers: 1 | 2 | 3 | null;
  collateralUsdc: number; addedMarginUsdc: number;
  entryPrice: number; exitPrice: number; size: number;
  priceResultUsdc: number; feesUsdc: number; fundingUsdc: number; slippageUsdc: number | null;
  netResultUsdc: number;
  ending: Ending;
  copiedFrom: string | null;
  madeOutsideGame: boolean;
  fills: FillRow[];
}
export interface Records {
  getNow(): Promise<NowView>;
  getTrades(q: RecordQuery): Promise<Page<TradeRow>>;
  getOrders(q: RecordQuery): Promise<Page<OrderRow>>;
  getCosts(q: RecordQuery): Promise<{ totals: CostTotals; page: Page<CostRow> }>;
  getCoins(q: RecordQuery): Promise<Page<CoinRow>>;
  getLiquidations(q: RecordQuery): Promise<Page<LiquidationRow>>;
  getTotals(): Promise<Totals>;
  toCsv(rows: unknown[]): string;
}
```

**Rules**

- **Trading words in code.** Following the correction document, `records/` and `wallet/` use trading words: `stopLoss`, `liquidated`, `fees`, `funding`. Game words such as bulls, troll, and burn-down appear only in `ui/` and `game/`.
- **Two implementations of `Records`:** one for Live that reads Phoenix, one for Paper that reads the local ledger. The Town hall UI cannot tell them apart.
- **`records/` never imports an engine or a wallet.** It takes an address and reads.
- **`TownStats` in the expansion spec is computed from `getTotals()`.** One source for the town, the leaderboard row, and the Totals tab.
- **The safety limits live in the UI layer,** in one `oneTapGuard` module that every action button goes through.

**New configuration**

| Name | Value |
| --- | --- |
| `NEXT_PUBLIC_PRIVY_APP_ID` | The app id from the Privy dashboard |
| Privy dashboard: login methods | Email and Google |
| Privy dashboard: embedded wallets | Solana, created at sign-in |
| Privy dashboard: allowed origins | The Vercel domain and localhost only |
| Provider config | `embeddedWallets.solana.createOnLogin: 'users-without-wallets'`, `embeddedWallets.showWalletUIs: false` |

## Build steps

Nine steps, numbered 44 to 52 to continue from the expansion spec. One step at a time, each with its own prompt from Claude in chat.

**Town hall**

| # | Step | Owner | Done when |
| --- | --- | --- | --- |
| 44 | Phoenix facts, no code changed. For each endpoint in the Town hall data table, report its fields, its paging, and whether positions group their own fills. Call each once for the test wallet and paste a trimmed sample | Claude Code | A written report, with the open questions on records answered |
| 45 | Records layer: `records/` types, the Live reader, the Paper ledger, trade notes, totals maths, CSV, with unit tests | Claude Code | Tests pass, and `/debug` prints the test wallet's real trades as rows |
| 46 | Town hall UI: building, panel, Trades tab first, then Now, Costs, Coins, Orders, Burn-downs, Totals, with filters, row expand, and export | Claude Code, Claude Design | Every figure in the Trades tab matches Phoenix's own history for the same wallet |
| 47 | One source: the Summary panel and the town buildings read from `records/` | Claude Code | A trade's Summary and its Town hall row show identical figures |

**Privy**

| # | Step | Owner | Done when |
| --- | --- | --- | --- |
| 48 | Privy setup: create the app in the Privy dashboard, add the app id, wrap the app in the provider, build the connect screen with two cards | Oghenekparobor, Claude Code | Signing in with email creates a Solana wallet and the game shows its address |
| 49 | `WalletSource`: put the Live engine behind it, with the external wallet as the first implementation | Claude Code | A Live trade with Solflare works exactly as before |
| 50 | One-tap: the Privy implementation with prompts off, Phoenix account setup for the new address, one tiny Live trade | Claude Code, Oghenekparobor | Open and close run with zero popups, and both transactions are on a Solana explorer |
| 51 | Funding and leaving: receive screen with QR, move from my wallet, send coins out, low-SOL warning, export my key, first-run checklist | Claude Code | A fresh sign-in can be funded, traded, emptied, and its key exported |
| 52 | Safety: `oneTapGuard`, labelled buttons, press and hold, idle pause, daily loss limit, Privy details text, then redeploy | Claude Code, Oghenekparobor | Each rule in the safety tables can be shown working on the public URL |

**Order and dependencies**

- Steps 44 and 45 touch no scene code and can start at any time.
- Step 49 must pass before step 50. It changes the Live path, so the Solflare check is not optional.
- Step 48 needs a Privy account set up by hand. Click-by-click directions come with that step.
- Steps 46 and 47 use the Summary fields from add-ons step 28, so they come after it.
- Commit after every passed step.

**If only part fits before the deadline**

1. Steps 48 to 50: one-tap trading working.
2. Step 52, reduced to labelled buttons, no double fire, and the Live warning.
3. Step 51, reduced to the receive screen and export my key.
4. Steps 44 to 46, reduced to the Trades tab.

## Open questions, risks, and cut order

**Records, answered by step 44**

- [ ] Does Phoenix group fills into positions with a stable id, so one closed trade is one row?
- [ ] Does trade history carry the fee per fill and the fill type (market, limit, liquidation, stop or take profit)?
- [ ] How far back does each history endpoint go, and how is it paged?
- [ ] Are these endpoints rate limited at the pace the Town hall would call them?
- [ ] Is realised PnL in Phoenix's figures before or after funding? Its history export states that funding is excluded from PnL.

**Privy, answered by steps 48 and 50**

- [ ] Does `showWalletUIs: false` remove the prompt on the exact Solana send call the game uses? The whitelabel page confirms it for Solana message signing and sending.
- [ ] What does Privy cost at the number of players expected, and what does its free tier allow?
- [ ] Is Privy's card funding available in the regions the players are in?
- [ ] Can network fees be sponsored for Privy wallets, so a new player does not need SOL before their first trade?
- [ ] Does Phoenix's builder registration work with the Privy wallet as fee payer, the same as with an external wallet?

**Risks**

| Risk | Effect | Response |
| --- | --- | --- |
| One-tap makes impulsive leveraged trading easier | Players lose faster | The safety rules: labelled buttons, press and hold over the limit, idle pause, optional daily loss limit |
| Sign-in takeover | Whoever controls the email controls the wallet | Say it plainly on the Privy card, advise bringing only trading funds, keep export one click away |
| A new wallet is empty | Players sign in and cannot trade | The first-run checklist, and move from my wallet in one approval |
| No SOL for fees | First action fails | Low-SOL warning before the action, and the sponsorship question above |
| Two wallets, two records | A player's history is split | State it in the comparison. Linking wallets is later work |
| Refactoring the Live path for `WalletSource` | The working Solflare flow breaks | Step 49 changes nothing else and must pass the Solflare trade before step 50 starts |
| History endpoints lack a field | A Town hall column is blank | Compute it, mark it with `~`, or drop the column. Never invent a figure |
| A third-party dependency in the trading path | Privy outage stops one-tap players | The own-wallet card always works, and key export lets a player move to it |

**Cut order if time runs short**

1. Daily loss limit and idle pause.
2. Card funding.
3. Move from my wallet. Keep receive with QR.
4. Town hall tabs other than Trades and Now.
5. CSV export.

Never cut once Privy ships: labelled buttons, no double fire, press and hold on Send coins out, and Export my key.

## Sources

- [Privy docs: Whitelabel, disabling wallet UIs](https://docs.privy.io/wallets/using-wallets/whitelabel)
- [Privy docs: Automatic wallet creation](https://docs.privy.io/basics/react/advanced/automatic-wallet-creation.md)
- [Privy docs: Migrating to 3.0, Solana wallet usage](https://docs.privy.io/basics/react/advanced/migrating-to-3.0)
- [Privy docs: Wallet export](https://docs.privy.io/wallets/wallets/export)
- [Privy docs: User wallets and key management](https://docs.privy.io/wallets/overview/solutions/user-wallets)
- [Privy docs: Getting started with Privy and Solana](https://docs.privy.io/recipes/solana/getting-started-with-privy-and-solana.md)
- [Phoenix docs index](https://docs.phoenix.trade/llms.txt)
- [Phoenix docs: History export](https://docs.phoenix.trade/history-export.md)
- [Phoenix API: Log in with Privy token](https://docs.phoenix.trade/api/auth/log-in-with-privy-token.md)
