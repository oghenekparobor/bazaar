# Bazaar update 2: three switchable farms and the Chief's news

Dec 4, 2026 · @Oghenekparobor

## Summary

Bazaar stays at three farms (gold mine, tree lot, cattle pen), the player can put any Phoenix market behind any farm, and the village chief gets a small news popup at the bottom of the screen. Owner: Oghenekparobor. Repo name for this document: `SPEC-UPDATE-2.md`.

| Part | What changes | When |
| --- | --- | --- |
| A. Three switchable farms | Farm count goes from five back to three. Any farm can be switched to any listed asset while it is idle. | Before the deadline (reported as 8 December 2026, 21:00 UTC) |
| B. The Chief's news | Bottom popup with village reports, calendar dates and real headlines. | Village reports and calendar can ship before the deadline. Headlines after. |

### What this replaces

- **[Update 1: five farms, any asset, isolated trades](https://claude.ai/artifact/Q23RyQAa2wSdRQZ1dUq6ZM):** only the farm count changes, from five back to three. The fishery and the oil rig are removed. Every other part of Update 1 stays as written: changing the asset behind a farm, the sign and the picker, isolated trades with separate coins per farm, leverage by asset with the 20x ceiling, closed hours for stocks, the World as settlements, Copy this harvest, and the changes it lists for the earlier documents. Part A below lists each place where "five" becomes "three".
- **Update 1 steps U1 to U7:** kept, with smaller scope. Part A's step table shows the new scope of each.
- **[Main spec](https://claude.ai/artifact/FPsr3nM5x63A7jEyFDEq3q), [add-ons](https://claude.ai/artifact/XR7pbZU5JEz4YBZTHaaukc), [expansion](https://claude.ai/artifact/Gim7ntGxND8cwEbVX8Ffgv), [correction 1](https://claude.ai/artifact/5mz1RCKScH54bpxuaiZDUb), [Town hall and Privy](https://claude.ai/artifact/3PmtC6EAgz1vAUF69aiMZC), [revenue](https://claude.ai/artifact/Mjo5YahVcDkMfd7CKwuJ7m), [analytics](https://claude.ai/artifact/HgiJxBjKmQ9MQxN8pNTgvx):** unchanged beyond what Update 1 already says. Part B reuses the Vercel functions and the Postgres database from the analytics spec.
- **Precedence:** where Update 1 and this document disagree, this document is the current design.

### Rules that still apply

- Every in-game event has exactly one job. The news popup informs. It never opens, closes or changes a trade.
- Engines use trading words. Game words live only in `game/` and `ui/`.
- Claude Code writes the code. Claude Design does the screens. Keys and seed phrases never go in chat, the repo or Claude Code.

## Part A: three farms, switchable assets

Part A is Update 1 scaled back to three farms. Each farm is a place with a fixed picture, and the asset on its sign is the player's choice, exactly as Update 1 describes.

| Farm | Product shown | Default asset | Can switch to |
| --- | --- | --- | --- |
| Gold mine | Gold | SOL | Any listed Phoenix market |
| Tree lot | Wood | BTC | Any listed Phoenix market |
| Cattle pen | Meat | ETH | Any listed Phoenix market |

### Where five becomes three

| Piece from Update 1 | Update 1 | Now |
| --- | --- | --- |
| Farms | Gold mine, cattle pen, tree lot, fishery, oil rig | Gold mine, tree lot, cattle pen |
| Trades at once | Up to five, one per farm | Up to three, one per farm |
| Isolated accounts in Live | One per farm, five | One per farm, three |
| Traps | One per farm, five | One per farm, three |
| Bull stations and attack paths | Five | Three |
| Market square counters, buyer queues, cash stacks | Five | Three |
| Farm strip chips in the HUD | Five | Three |
| Reset to defaults | SOL, ETH, BTC, fishery default, NVDA | SOL, BTC, ETH |
| The World | A settlement draws up to five trades, "+N more" beyond that | Draws up to three, "+N more" beyond that |
| New sprites | Fishery, oil rig, fish crates, oil barrels, net and pump poses | None of these. Sign, counter and closed overlay are still needed |
| Layout | Five farms in an arc | The three-farm layout from the main spec, plus signs and three counters |
| Default stock farm | Oil rig on NVDA | None. A player who wants a stock switches a farm to it |

### Carried over from Update 1 without change

- The sign with the ticker as its largest text, and the Change button.
- The picker: live list from Phoenix, grouped by type, search, price and change today, largest crew, open or closed, wind and rain, pre-IPO markets left out.
- Coins at home, coins at market, coins on a farm. A burn-down loses that farm's coins only.
- Leverage by asset, the crew table, `MAX_GAME_LEVERAGE` at 20x, and worker bands.
- Closed hours for stocks, commodities and FX: lantern, Closed tag, countdown, one warning.
- Copy this harvest, Town hall columns, Pack up all, the Coins at risk figure.
- Every open question that step U1 answers.

The rules, types and notes below restate the parts that Claude Code needs with the three-farm values.

### Switching rules

1. A farm can switch only while idle: no open trade and no traps (resting orders) on it.
2. If the farm is busy, the picker opens read-only with one line: "Close this farm's trade and clear its traps to switch."
3. One asset can sit behind only one farm at a time. An asset already in use is greyed out in the picker with the farm's name beside it.
4. Switching is free and instant. It sends no transaction.
5. The farm keeps its look and its product. A signboard on the farm shows the asset ticker and its class.
6. The three farms trade at the same time. Each trade is isolated, so one farm burning down does not touch the others (unchanged from Update 1).
7. Leverage follows the asset, not the farm (unchanged from Update 1):
   - `gameMax = min(assetMax, 20)`
   - 1 worker = 1x, 2 workers = `max(2, round(gameMax / 4))`, 3 workers = `gameMax`
8. If the asset's market is closed (stocks outside trading hours), the signboard shows "Market closed" and the next opening time. What Phoenix allows while closed is checked in step U1.

### Types

```ts
export type FarmId = "goldMine" | "treeLot" | "cattlePen";
export type MarketSymbol = string;
export type AssetClass = "crypto" | "equity" | "etf" | "commodity" | "fx";

export interface FarmAssignment {
  farm: FarmId;
  symbol: MarketSymbol;
  assetClass: AssetClass;
  maxLeverage: number;   // from the Phoenix market list
}

export const DEFAULT_ASSIGNMENTS: Record<FarmId, MarketSymbol> = {
  goldMine: "SOL",
  treeLot: "BTC",
  cattlePen: "ETH",
};

// store
assignments: Record<FarmId, FarmAssignment>;
positions: Record<FarmId, Position | null>;

// engine (unchanged signatures from Update 1)
assign(farm: FarmId, symbol: MarketSymbol): Promise<void>;
open(farm: FarmId, params: OpenParams): Promise<void>;

// pure helpers
export function canSwitch(farm: FarmId, state: GameState): { ok: boolean; reason?: "openTrade" | "restingOrders" };
export function isSymbolTaken(symbol: MarketSymbol, state: GameState): FarmId | null;
```

### Where the assignment is saved

- Saved in the browser per wallet address (`localStorage` key `bazaar.assignments.<wallet>`).
- On load, the live trade wins: if Phoenix shows an open trade on a farm's isolated account, that trade's symbol becomes the farm's asset, whatever was saved.
- Paper mode saves under the key `bazaar.assignments.paper`.

### The asset picker

- Opens from the farm's signboard.
- Search box plus tabs: Crypto, Stocks, ETFs, Commodities, FX.
- Each row shows: ticker, name, top leverage in the game, market open or closed, and "in use on \<farm>" where it applies.
- The list comes from `GET /v1/view/exchange/markets`, cached for 10 minutes.
- Confirm button reads "Put \<ticker> behind the \<farm>".

### Effects on other features

- **Town hall:** every record already carries the symbol. Add the farm name beside it.
- **The World:** unchanged. Traders are shown as people, not by asset.
- **Analytics:** add `farm` and `symbol` to trade events, and one new event `farm_asset_switched` (farm, from, to).
- **Builder fee:** unchanged, it follows notional.
- **Art:** only three farm scenes are needed. The fishery and oil rig scenes are parked.

## Part A build steps

The seven steps from Update 1 stand, each with a smaller scope. Each is one prompt (Claude Code or Claude Design) ending in a status report pasted back to chat. Order is unchanged: U1 first, C1 together with U2, then U3, then U5 and U6 side by side, then U4, then U7.

| Step | Scope now | Owner | Done when |
| --- | --- | --- | --- |
| U1. Phoenix facts | Unchanged. No code. Market list fields, Zcash, isolated subaccount setup and funding, approvals, stop loss and take profit on isolated trades, closed-market behaviour, leverage by size. | Claude Code | A written report answering every open question in Update 1. |
| U2. Types and maths | `FarmId` has three values. `assignments`, `DEFAULT_ASSIGNMENTS`, `canSwitch`, `isSymbolTaken`, `crewLeverage`, `workersFor`, symbol-keyed price feed, `listMarkets`. | Claude Code | Update 1's unit tests pass, with three farms. `/debug` lists live markets with crew sizes. |
| U3. Paper engine | Positions, traps and assignments for three farms. Closed hours and the price bound. State migration from the old single trade. | Claude Code | Three paper trades run at once on three different assets, and liquidating one leaves the other two and coins at market unchanged. |
| U4. Live engine | One isolated subaccount per farm, three in total. Coins on and off. Every action addressed to a farm. | Claude Code, Oghenekparobor | Two small Live trades run at once on two farms, and closing one returns only its coins. |
| U5. Design | No new farms. Three counters, the farm sign with Change, the closed overlay, the three-chip farm strip, the picker. Sent as one brief with C2 (bears, bulls, fire). | Claude Design | Scene mock with three farms, signs, counters and the picker. |
| U6. Scene and HUD | Three farms and stations, three attack paths, three counters, farm strip, farm selection, Pack up all. | Claude Code | Two paper trades show two separate bear attacks, and one burning down leaves the other working. |
| U7. Assets | Change button, picker, assignment rules and saving, reset to defaults, closed farms, crew sizes by asset in the Trip panel, World and Town hall updates, the `farm_asset_switched` event. | Claude Code | The tree lot can be changed from BTC to NVDA when idle, is refused when working, and a 10x stock offers 3 workers (10x). A repo search finds no "fishery" or "oilRig". |

If only part fits before the deadline: U2, U3 and U6 in Paper with the three default assets, then U7 with crypto and stocks only in the picker. If isolated trades are not working in Live in time, Live stays at one trade at a time and the game says so, as Update 1 already allows.

- [x] U1 Phoenix facts
- [x] U2 Types and maths (with C1)
- [x] U3 Paper engine
- [ ] U4 Live engine
- [x] U5 Design (with C2)
- [x] U6 Scene and HUD
- [ ] U7 Assets

## Part B: the Chief's news

A messenger brings the village chief short news about the assets behind the three farms. It appears as a small card at the bottom of the screen, never covers the farms, and can be skipped or ignored.

### Three kinds of news

| Kind | What it tells the chief | Where the data comes from | Needs a key |
| --- | --- | --- | --- |
| Village report | What happened on your own farms | Game state and Phoenix data already in the game | No |
| Calendar | A dated event is coming for an asset you hold | Phoenix market hours, earnings dates, a hand-kept list of macro dates | Earnings only |
| Headline | A real news story about an asset behind one of your farms | News providers (next section) | Yes |

### The card

- **Place:** bottom centre, above the bottom bar. Width up to 420 px on desktop, full width minus margins on mobile.
- **Content:** a messenger icon, one in-character line, the headline, a short summary (up to 160 characters), the source name, and the age ("2 h ago").
- **Actions:**
  - "Read" opens the source link in a new tab (headlines only).
  - "Open farm" moves the camera to that farm and opens its panel.
  - "Skip" closes the card.
- **Read only:** no action on the card opens, closes or changes a trade.
- **Ignoring it:** the card leaves on its own after 12 seconds. Hovering or touching it pauses the timer.
- **Queue:** one card at a time. Others wait their turn.
- **Limits so it never nags:**
  - At most one card every 90 seconds.
  - At most 6 headline cards per hour.
  - No card while a trade confirmation, the asset picker or a wallet prompt is open.
  - An item is shown once per player. Seen item ids are saved in the browser.
  - Headlines older than 24 hours are not shown.
- **Settings:** one switch per kind (village reports, calendar, headlines) and one master switch. All on by default.
- **Missed news:** the Town hall gets a "Messenger's log" tab listing the last 50 items, newest first.

### In-character copy

The chief line is written by us from templates. The headline and the source name are shown exactly as the publisher wrote them, so real news is never reworded into something it did not say.

| Kind | Template | Example |
| --- | --- | --- |
| Headline | "Chief, word from the {farm}: {headline}" | "Chief, word from the gold mine:" followed by the real headline |
| Calendar, earnings | "Chief, the owners behind the {farm} report their takings {when}." | "...report their takings tomorrow after the market closes." |
| Calendar, macro | "Chief, the kingdom announces {event} {when}. Markets may stir." | "...announces its price count (CPI) tomorrow." |
| Calendar, market hours | "Chief, the {farm}'s market {opens or closes} in {time}." | "...the tree lot's market closes in 30 minutes." |
| Village report, away summary | "Chief, while you were away: {summary}" | "...the rent collector visited 4 times and took 1.20 USDC." |
| Village report, closed trade | "Chief, the {farm} has {result}." | "...the cattle pen rang its bell and banked 18.40 USDC." |

### One job each

- Bears, bulls, the bell, the troll and the rent collector keep showing what is happening now.
- Village reports cover only what the player was not there to see, or a result that has already finished.
- Calendar and headlines cover the outside world. They never repeat something the farm already shows.

## Part B: data sources

Finnhub is the main headline source, Alpaca is the stock backup, and crypto beyond Bitcoin has no good free source yet. These choices come from three test runs with real keys on 4 December 2026.

### What each kind uses

| Need | Source at launch | Cost | Later upgrade (behind a switch) |
| --- | --- | --- | --- |
| Village reports | Game state, Phoenix data | 0 | None needed |
| Market open and close | Phoenix market calendars | 0 | None needed |
| Stock and ETF headlines | Finnhub company news | 0 | Alpaca as fallback when Finnhub fails |
| Bitcoin headlines | Finnhub crypto feed, matched by text | 0 | CoinGecko news |
| SOL, ETH and other coin headlines | Finnhub crypto feed, matched by text (few results) | 0 | Free publisher RSS feeds (untested), then CoinGecko news |
| Gold, oil, FX headlines | None. These farms get village reports and calendar only. | 0 | Open |
| Earnings dates | Finnhub earnings calendar | 0 | None needed |
| Macro dates (CPI, Fed, jobs) | Hand-kept list in the repo, about 20 dates a year | 0 | FRED release dates |

### Test results, 4 December 2026

| Asset | Finnhub (free key) | Alpaca (free key) | Marketaux (free key) |
| --- | --- | --- | --- |
| NVDA | Good. 246 items in 3 days, newest about 2 hours old | Works. Newest about 12 hours old | Weak. Passing mentions |
| AAPL | Good. 240 items, newest about 3.5 hours old | Works. Newest about 19 hours old | Mixed |
| BTC | Usable. 38 of 91 crypto items | Nothing | Good |
| ETH | 2 of 91 items | Nothing, or the wrong company | Weak. Passing mentions |
| SOL | 1 of 91 items | Nothing, or the wrong company | Weak, or about a week old |
| Zcash | Not tested | Not tested | Good, but few articles |
| Gold | 2 mentions | Nothing, or a mining company | Mixed, through a gold fund |
| Crude oil | Not tested | Not tested | Poor |

Other findings from the same runs:

- Finnhub's free key allows 60 calls a minute. Its earnings calendar works. Its economic calendar is refused (403).
- Finnhub crypto items carry no coin tags, and about half have no summary.
- Marketaux's free plan is 25 requests a day at 3 articles each, which is too small for this feature.
- The Alpaca live stream result was cut off in the report and is still unknown.

### Providers ruled out for now

| Provider | Reason |
| --- | --- |
| Marketaux | Weak relevance, 25 requests a day on the free plan |
| Alpaca real-time (paid) | About 99 USD a month for the plan above Basic, and its news was the stalest for stocks with no crypto on this key |
| CoinGecko news | Right quality for coins, but the news endpoint needs the Analyst plan at about 129 USD a month. Planned upgrade once fees cover it |
| CryptoPanic | From 50 USD a week |
| CoinDesk Data | Free tier retired in May 2026 |
| Crypto Briefing | No API access available to us |
| NewsAPI.org, GNews | Free plans are not for commercial use |

### Licence flags to clear before launch

- **Finnhub:** its pricing page lists the licence as personal use. Bazaar earns a builder fee, so written permission is needed before headlines go live.
- **Alpaca:** its plan page places these plans with individual traders and personal apps. The same written check is needed before using it as a fallback in production.
- **Display rule for every source:** show the headline, source name and link. Keep the summary short. Never store or show full article text.
- No legal review has been done.

Sources for prices and limits, as found by search on 4 December 2026: [Finnhub pricing](https://api.finnhub.io/pricing), [Alpaca market data plans](https://docs.alpaca.markets/us/docs/about-market-data-api), [Marketaux pricing](https://marketaux.com/pricing), [CoinGecko news API](https://www.coingecko.com/en/api/news), [CryptoPanic plans](https://cryptopanic.com/developers/api/plans), [FRED release dates](https://fred.stlouisfed.org/docs/api/fred/releases_dates.html).

## Part B: server design

The game never calls a news provider directly. One Vercel function fetches news per asset, saves it in Postgres, and every player reads the saved copy. News is at most 10 minutes old, the keys stay on the server, and no always-on server is needed.

### How a request flows

1. The game calls `GET /api/news?symbols=SOL,NVDA,ETH` on load and every 10 minutes while the tab is visible. The symbols are the three assigned assets.
2. For each symbol the function checks `news_fetch_log`.
3. If the last fetch is under `NEWS_TTL_MINUTES` old, it reads from `news_items` and returns.
4. If it is older, the function claims the fetch by updating the log row first, so two players arriving together cause one provider call, not two.
5. It calls the provider for that asset class, keeps the newest items, removes duplicates, saves them, and returns.
6. If the provider fails, it returns the saved items it already has and records the error. The game shows nothing rather than an error.
7. The game drops items the player has already seen and queues the rest as cards.

Only assets that someone has assigned to a farm are ever fetched. An asset nobody uses costs no calls.

### Tables (same Postgres database as the analytics spec)

```sql
create table news_items (
  id               bigserial primary key,
  provider         text not null,          -- 'finnhub_company' | 'finnhub_crypto' | 'alpaca'
  provider_item_id text not null,
  symbol           text not null,          -- Phoenix symbol, e.g. 'NVDA'
  headline         text not null,
  summary          text,                   -- trimmed to 160 characters
  url              text not null,
  source_name      text not null,
  image_url        text,
  published_at     timestamptz not null,
  fetched_at       timestamptz not null default now(),
  unique (provider, provider_item_id, symbol)
);
create index on news_items (symbol, published_at desc);

create table news_fetch_log (
  symbol          text not null,
  provider        text not null,
  last_fetched_at timestamptz not null,
  last_status     text not null,           -- 'ok' | 'error' | 'empty'
  primary key (symbol, provider)
);

create table calendar_events (
  id        bigserial primary key,
  kind      text not null,                 -- 'earnings' | 'macro'
  symbol    text,                          -- null for macro events
  title     text not null,
  starts_at timestamptz not null,
  source    text not null,                 -- 'finnhub' | 'manual'
  unique (kind, symbol, starts_at)
);
```

### Provider interface

```ts
export interface NewsItem {
  providerItemId: string;
  symbol: MarketSymbol;
  headline: string;
  summary: string | null;
  url: string;
  sourceName: string;
  imageUrl: string | null;
  publishedAt: string; // ISO
}

export interface NewsProvider {
  id: string;
  supports(assetClass: AssetClass): boolean;
  fetchLatest(symbol: MarketSymbol, sinceIso: string): Promise<NewsItem[]>;
}
```

| Provider module | Asset classes | Notes |
| --- | --- | --- |
| `finnhubCompany` | equity, etf | One call per ticker. Keep the newest 20, drop duplicates by link and by headline. |
| `finnhubCrypto` | crypto | One call returns the whole crypto feed, saved once and matched to coins by text. |
| `alpacaNews` | equity, etf | Used only when Finnhub returns an error or nothing. Paper account keys only. |
| `rssCrypto` | crypto | Not built yet. Behind a switch after a coverage test. |
| `coingeckoNews` | crypto | Not built yet. Paid. Behind a switch. |

### Matching crypto items to a coin

- An alias map per coin, for example SOL: "Solana", "SOL". ETH: "Ethereum", "Ether", "ETH". BTC: "Bitcoin", "BTC".
- A match needs the name or the upper-case ticker as a whole word in the headline. Summary-only matches are ignored, since they are usually passing mentions.
- One item can match more than one coin and is saved once per coin.

### Other endpoints

- `GET /api/calendar?symbols=...` returns events in the next 7 days for those symbols plus all macro events.
- `GET /api/cron/calendar` runs once a day, pulls earnings dates for assigned stock symbols from Finnhub, and loads the macro list from `data/macro-dates.json` in the repo.
- Both news and calendar endpoints are rate limited per IP and return only public data.

### Configuration

| Variable | Where | Value at launch |
| --- | --- | --- |
| `FINNHUB_API_KEY` | Vercel, server only | Your key |
| `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY` | Vercel, server only | Paper account keys |
| `NEXT_PUBLIC_NEWS_ENABLED` | Vercel | `true` |
| `NEWS_HEADLINES_ENABLED` | Vercel | `false` until the licence check is done |
| `NEWS_TTL_MINUTES` | Vercel | `10` |
| `NEWS_CRYPTO_PROVIDERS` | Vercel | `finnhub_crypto` |
| `NEWS_REALTIME_ENABLED` | Vercel | `false` |

- Keys are never exposed to the browser, never committed, and never pasted into chat or Claude Code.
- `NEWS_REALTIME_ENABLED` is reserved. Turning it on later needs a small always-on worker outside Vercel that holds a provider stream and writes into the same `news_items` table. The game code does not change.

### Analytics events (Mixpanel)

`news_shown`, `news_link_opened`, `news_open_farm`, `news_skipped`, each with kind, symbol and farm. No headline text is sent.

## Part B build steps

Eight steps. N1 to N3 need no keys and no database, so they can ship before the deadline if Part A is done. N4 onward comes after the hackathon.

| Step | What gets built | Done when | Before deadline |
| --- | --- | --- | --- |
| N1. The card and its queue | Claude Design draws the card. Claude Code builds the card, the queue, the 12 second timer, the limits, and the three settings switches, fed by fake items. | Fake items show one at a time at the bottom, can be skipped, and never appear over a wallet prompt or trade confirmation. | Possible |
| N2. Village reports | Away summary on return, and one report per trade closed by stop, bell or burn-down. Built from the store, with the templates in this document. | Closing a Paper trade by stop loss produces one card. Returning after 10 minutes away produces one summary card. | Possible |
| N3. Market hours and macro dates | Market open and close cards from Phoenix calendars. `data/macro-dates.json` with the hand-kept list and cards one day before and on the day. | A stock farm shows a closing card 30 minutes before close in a test with a faked clock. | Possible |
| N4. Tables and the news endpoint | The three tables, `GET /api/news`, the fetch claim, and the `finnhubCompany` provider. | Two calls within 10 minutes for NVDA cause one Finnhub call. Items carry headline, summary, link and source. | After |
| N5. Headline cards | The game calls the endpoint, filters seen items, and shows headline cards with Read and Open farm. Messenger's log tab in the Town hall. | Switching a farm to AAPL brings AAPL headlines within one refresh. | After |
| N6. Earnings dates | Daily cron, `calendar_events`, and earnings cards. | A stock with a date in the next 7 days shows one card the day before and one on the day. | After |
| N7. Crypto and fallback | `finnhubCrypto` with text matching, and `alpacaNews` as the stock fallback. | BTC farm receives headlines. Forcing a Finnhub error makes a stock farm fall back to Alpaca. | After |
| N8. Analytics and switches | The four Mixpanel events, the configuration switches, and a kill switch test. | Setting `NEWS_HEADLINES_ENABLED=false` removes headline cards without a redeploy of game code. | After |

Later, each behind its own switch and each after its own test: publisher RSS for SOL and ETH, CoinGecko news, and the real-time worker.

- [x] N1 The card and its queue
- [x] N2 Village reports
- [x] N3 Market hours and macro dates
- [ ] N4 Tables and the news endpoint
- [ ] N5 Headline cards
- [ ] N6 Earnings dates
- [ ] N7 Crypto and fallback
- [ ] N8 Analytics and switches

## Open decisions, risks and cuts

### Decisions made in this document that you have not confirmed

| Decision | Why | Easy to change |
| --- | --- | --- |
| No farm defaults to a stock now that the oil rig is gone | The three defaults are SOL, BTC and ETH, as before Update 1 | Yes |
| Real headlines are shown word for word, only the chief line is in character | Rewording real news risks saying something the publisher did not | Yes, with an LLM rewrite later |
| Headlines ship switched off until the licence check | Finnhub and Alpaca free plans are worded for personal use | Yes, one variable |
| News is at most 10 minutes old, not live | No always-on server, and free plans cover it | Yes, `NEWS_TTL_MINUTES` |
| Gold, oil and FX farms get no headlines | No tested source covers them | Yes, when a source is found |

Carried over from Update 1 and still awaiting your approval there: switch only while idle, one asset per farm, the farm keeps its picture, and the 20x ceiling.

### Still open from earlier documents

- Short trades: do bulls attack and bears defend (swap), or do bears always attack?
- Slippage: bandits or bees?
- Builder fee of 2 bps: not yet confirmed.
- What is actually built today. No status report has been pasted back yet.
- Whether Zcash is listed on Phoenix, and what Phoenix allows while a stock market is closed (both answered by step U1).

### Risks

- **Deadline:** Part A touches types, store and both engines. If U1 to U3 are not passing by 6 December, cut U7's picker to a plain list of crypto and stock markets.
- **Thin crypto news:** SOL and ETH farms will mostly see village reports and calendar cards until RSS or CoinGecko is added. The feature must look complete without headlines.
- **Provider terms:** a provider can refuse commercial display. The provider interface keeps a swap to a one-file change.
- **Wrong-match headlines:** text matching can attach an unrelated story to a coin. Headline-only, whole-word matching reduces this. The Skip action and the per-kind switch are the player's remedy.
- **Not financial advice:** the card states the source and never suggests a trade.

### Cut from this update

- Fishery and oil rig farms.
- Marketaux, Crypto Briefing, CryptoPanic and paid Alpaca real-time.
- Headlines for gold, oil and FX.
- LLM rewriting of summaries.
- Push notifications and email for news.
- Acting on news from the card (copying a trade, one-tap open).
