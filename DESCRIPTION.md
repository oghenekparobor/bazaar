# Bazaar

**Trade Solana perps by running a farm.**

Play: https://www.bazaarr.fun
X: https://x.com/bazaar_dot_fun
Solana Seeker: submitted to the Solana dApp Store, pending approval.

## What it is

Bazaar is a farming game where every farm is a real perpetual futures trade on Phoenix. You pick a farm, send a crew to work it, and watch the trade play out as a living scene instead of a chart and an order form.

The island has three farms: a tree lot, a cattle pen and a gold mine. Each one trades a market you choose from Phoenix's live list: crypto, stocks, gold and more. You can run all three at once. Open a trade and your crew cuts, herds or mines, buyers queue at the storefront, and the cash stack shows how you're doing.

## Why

Perps are among the most traded products in crypto and among the hardest to learn. A newcomer meets leverage, margin, liquidation, funding, fees and slippage all at once, and most learn by losing money. Bazaar shows what those numbers mean and keeps the real numbers beside the picture.

## What you see and what it means

- **Crew of 1, 2 or 3 workers:** your leverage, up to 20x.
- **Queue of buyers:** where the price is heading. Happy buyers when it helps you, angry ones waving IOUs when it hurts.
- **Cash stack:** your profit or loss in USDC, after costs.
- **Bears from the forest:** liquidation getting closer. They prowl, then attack and light fires, then the farm is ablaze. At liquidation it burns down. On a short the sides swap: bulls charge from the hills and bears stand guard.
- **Bull station:** your stop-loss. Bulls on guard hold a line the bears cannot pass. An empty station reads "No bulls on guard".
- **Bell:** take-profit.
- **Fence:** added margin, which pushes the bears back.
- **Troll at the toll gate:** the trading fee.
- **Bandits on the road:** slippage.
- **Rent collector:** funding, paid or received.
- **Wind:** volatility. **Rain:** liquidity, measured by walking the live order book.
- **Stampede:** a sudden price move within a minute.
- **The Chief's news:** market calendar events and village reports while you trade. Live headlines are built and switched on once the news providers approve.

Each picture has one meaning, and nothing happens by chance. Every event is driven by a real number from your position or from Phoenix. When the price recovers, the fires shrink and the bears go back to the forest.

## How a trade goes

1. Arrive in Paper mode with 1,000 paper coins on live prices. No wallet needed.
2. Pick a farm and its market, choose long or short, load coins, choose a crew.
3. The crew walks to the toll gate, pays the troll when the order fills, and starts work.
4. Watch the queue, the cash stack and the forest. Station bulls, hang a bell, build a fence, add size or close part of the trade.
5. Pack up to close. A receipt shows what came in, what went out, and where every cost went.

A trade ends one of four ways: packed up, bell rang, bulls held the line, or burned down. The town hall keeps your full history, with every fee and funding payment, and exports it to CSV.

## What is real

In Live mode, every trade is a real order on Phoenix, signed by your own wallet with your own USDC.

- **Any Solana wallet works:** Phantom, Solflare, Jupiter, Backpack. Or sign in with Privy for a one-tap embedded wallet.
- **On the Solana Seeker:** an Android app for the Solana dApp Store, submitted and pending approval. It runs the same live game, and trades are approved in the phone's own wallet through Mobile Wallet Adapter.
- **No separate sign-up.** The game sets up your Phoenix trading account inside your first deposit.
- **One isolated account per farm.** Each farm trades in its own isolated Phoenix subaccount, so one bad trade can only lose its own farm's coins. Opening a trade takes one transaction and one approval.
- **Non-custodial.** Bazaar holds no keys and no funds. You approve every action and can withdraw at any time.
- **A clear fee.** Bazaar earns a small fee on Live fills through Phoenix's builder route, capped at 5 basis points in the code and shown on every receipt.
- **Paper mode** uses the same live prices, order book, fees and funding, so it is a faithful rehearsal.

## Design rules

- One picture, one meaning.
- The USDC number is always shown beside the picture.
- Risk is drawn as large as reward.
- Every danger has a defence you control.
- Nothing rewards trading more. No points for volume, trade count or leverage.

## How it is built

- **Front end:** Next.js 16, React 19 and TypeScript, with a hand-built canvas renderer for the island.
- **Trading:** the Phoenix Rise SDK for orders, and Phoenix's public API for prices (one WebSocket), candles, funding and the order book. Wallets come through Privy and Wallet Standard, and Mobile Wallet Adapter on the Seeker.
- **Two engines:** one trading interface sits in front of a Paper engine and a Live engine, so the scene behaves the same in both. Trades are built and signed in the browser.
- **Server:** keeps a trade log in Postgres. It checks every reported fill on Solana before saving it, and a nightly job reads Phoenix history to add stop-loss and take-profit fills that happened while the tab was closed.
- **Seeker app:** a signed Android WebView shell made with Solana Mobile's webshell tool. It loads the live site, so game updates reach the phone without a new store release.
- **Tests:** 250 automated tests.

---

Bazaar is not an exchange and does not give advice.
