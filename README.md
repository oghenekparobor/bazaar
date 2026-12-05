# Bazaar

**Perps, as a pixel farm.** Bazaar is a web game where every farm is a real perpetual futures trade on [Phoenix](https://phoenix.trade), on Solana. Built for the Solana Perps and Prediction Markets hackathon.

**Play:** [bazaarr.fun](https://www.bazaarr.fun)

Start with practice coins in Paper mode. When you're ready, switch to Live, and the same game places real Phoenix orders from your own wallet.

## Why

Perp exchanges show everything and explain nothing. Beginners lose money to things they can't see: how close the liquidation price is, the fees, funding charged every hour, and slippage on a thin order book. Bazaar turns each of those into something on the island you can watch happen.

## How the game maps to a trade

| On the island | In the trade |
|---|---|
| A farm (choose its market: crypto, stocks, gold and more) | One position. Run up to three at once |
| Filling crates | Going long (or short) with your collateral |
| Your crew | Leverage, up to 20x. A bigger crew means bigger wins and bigger losses |
| Bears walking toward the farm | Distance to the liquidation price. If they arrive, the trade is liquidated |
| Bulls on guard | Stop-loss. The trade closes itself before the bears arrive |
| The bell | Take-profit |
| The rent collector | Funding, paid or received each interval |
| The toll troll | Exchange fees |
| Rain | Liquidity: slippage measured by walking the live order book for a 10,000 USDC order |
| Bandits | Slippage on your fill |
| The receipt | Every fee, funding payment and slippage cost when you pack up |
| The town hall | Full trade history, costs, and CSV export |
| The Chief's news | Headlines about your markets while you trade |

## How it works

```
Browser (Next.js 16, React 19)
 ├─ Phoenix API ── one WebSocket for prices, REST for candles, markets, order books, funding
 ├─ Privy ──────── embedded or your own Solana wallet
 └─ Rise SDK ───── builds orders; your wallet signs and sends them to the Phoenix program
Server (Next.js routes + Postgres)
 ├─ /api/track ─── records fills, each one checked on chain first
 ├─ /api/cron/reconcile ── nightly: reads Phoenix history, adds fills the browser never saw
 └─ /api/cron/news ─────── every minute: headlines for watched markets, stored once for every player
```

- **One trading contract, two engines.** The game talks to one `TradingEngine` interface (`src/engine/types.ts`).
  - The **Paper** engine simulates fills on Phoenix's live prices, with slippage from the real order book, the real taker fee and the real funding rate.
  - The **Live** engine sends the same actions to Phoenix as real orders.
  - A test keeps game words out of the trading code.
- **Isolated account per farm.** Each farm trades in its own isolated Phoenix subaccount, so one bad trade can only lose its own farm's coins. Opening a trade registers the subaccount, moves the collateral and places the market order in one transaction and one wallet approval. Packing up moves the collateral back.
- **Non-custodial.** Orders are signed by the player's wallet. Bazaar never holds funds.
- **Records you can trust.** The server only saves a reported fill after checking on Solana that:
  - the transaction exists and succeeded
  - the player's wallet signed it
  - it called the Phoenix program
  - it's recent

  A nightly job then reads each wallet's Phoenix history to add stop-loss and take-profit fills that happened while the tab was closed, and to correct any wrong amounts.
- **Revenue.** Bazaar charges a small fee on each Live fill through Phoenix's builder route. Phoenix collects it on chain, the code caps it at 5 basis points, and every receipt shows it.
- **Headlines.** A single scheduled job fetches headlines for the markets players are watching and stores them. Every player reads that copy, which keeps the game inside the providers' rate limits however many people play. Headlines are switched off on the live site until the news providers give permission.

## Project layout

| Folder | What's in it |
|---|---|
| `src/engine` | The trading contract, Paper and Live engines, price feed, maths, builder fee |
| `src/game` | The island, its pictures and animations |
| `src/ui` | HUD, panels, receipt, town hall |
| `src/store` | Game and news state |
| `src/wallet` | Privy and wallet adapters |
| `src/server` | Fill checks, nightly reconcile, news, database access |
| `src/app/api` | Server routes, including the two scheduled jobs |
| `db/schema.sql` | The database schema |

## Run locally

Needs Node 20 or later.

```bash
cp .env.example .env.local   # fill in the values; .env.local is git-ignored
npm install
npm run dev                  # http://localhost:3000
```

Paper mode only needs `NEXT_PUBLIC_RPC_URL` and `NEXT_PUBLIC_PHOENIX_API_URL`. Every other setting is optional and explained in `.env.example`:

| Setting | Turns on |
|---|---|
| `NEXT_PUBLIC_PRIVY_APP_ID` | One-tap Privy wallets |
| `NEXT_PUBLIC_BUILDER_*` | The Bazaar fee. The authority is a **public** address only; never put a seed phrase or private key anywhere in this project |
| `DATABASE_URL`, `HELIUS_API_KEY` | Trade records and the on-chain checks. Run `db/schema.sql` once in your database's SQL editor |
| `ADMIN_WALLETS`, `ADMIN_SESSION_SECRET` | The `/admin` page |
| `CRON_SECRET` | The scheduled jobs. Vercel Cron runs the nightly reconcile (`vercel.json`); call `/api/cron/news` every minute from an outside scheduler with `Authorization: Bearer <CRON_SECRET>` |
| `NEWS_HEADLINES_ENABLED` and the Finnhub / Alpaca keys | Real headlines |

## Tests

```bash
npm test
```

204 tests cover the engines, the maths, the records and the news. Database tests run against a real Postgres in memory (PGlite).
