# Bazaar

**Trade Solana perps by running a farm.**

Play: https://www.bazaarr.fun
X: https://x.com/bazaar_dot_fun
Solana Seeker: submitted to the Solana dApp Store, pending approval.

## What it is

Bazaar is a farming game where every farm is a real perpetual futures trade on Phoenix. You pick a farm, send a crew to work it, and watch the trade play out as a living scene instead of a chart and an order form.

The island has three farms: a tree lot, a cattle pen and a gold mine. Each trades a market you pick from Phoenix: crypto, stocks, gold and more. You can run all three at once. Open a trade and your crew cuts, herds or mines, buyers queue at the storefront, and the cash stack shows how you're doing.

## Why

Perps are among the most traded products in crypto and among the hardest to learn. A newcomer meets leverage, margin, liquidation, funding, fees and slippage all at once, and most learn by losing money. Bazaar shows what those numbers mean.

## What you see and what it means

- **Crew of 1, 2 or 3 workers:** your leverage, up to 20x.
- **Queue of buyers:** where the price is heading. Happy buyers when it helps you, angry ones waving IOUs when it hurts.
- **Cash stack:** your profit or loss in USDC, after costs.
- **Bears from the forest:** liquidation getting closer. They prowl, attack and light fires, and at liquidation the farm burns down. On a short the sides swap: bulls charge from the hills and bears stand guard.
- **Bull station:** your stop-loss. Bulls on guard hold a line the bears cannot pass.
- **Bell:** take-profit.
- **Fence:** added margin, which pushes the bears back.
- **Troll at the toll gate:** the trading fee.
- **Bandits on the road:** slippage.
- **Rent collector:** funding, paid or received.
- **Wind:** volatility. **Rain:** liquidity, read from the live order book.
- **Stampede:** a sudden price move within a minute.
- **The Chief's news:** market calendar events and village reports.

Nothing happens by chance: every event is driven by a real number from your position or from Phoenix. When the price recovers, the fires shrink and the bears go back to the forest.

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
- **On the Solana Seeker:** the same live game as an Android app, with trades approved in the phone's wallet through Mobile Wallet Adapter.
- **No separate sign-up.** Your Phoenix trading account is set up inside your first deposit.
- **One isolated account per farm.** Each farm has its own isolated Phoenix subaccount, so a bad trade only risks that farm's coins. Opening a trade takes one transaction and one approval.
- **Non-custodial.** Bazaar holds no keys and no funds. You approve every action and can withdraw at any time.
- **A clear fee.** Bazaar earns a small fee on Live fills via Phoenix's builder route, capped at 5 basis points and shown on every receipt.
- **Paper mode** uses the same live prices, order book, fees and funding.

## Design rules

- One picture, one meaning.
- The USDC number is always shown beside the picture.
- Risk is drawn as large as reward.
- Every danger has a defence you control.
- Nothing rewards trading more: no points for volume or leverage.

## How it is built

- **Front end:** Next.js 16, React 19 and TypeScript, with a hand-built canvas renderer for the island.
- **Trading:** the Phoenix Rise SDK for orders, and Phoenix's public API for prices, candles, funding and the order book. Wallets via Privy, Wallet Standard and Mobile Wallet Adapter.
- **Two engines:** one trading interface over a Paper engine and a Live engine, so the scene behaves the same in both. Trades are built and signed in the browser.
- **Server:** keeps a trade log in Postgres. It verifies every fill on Solana, and a nightly job adds stop-loss and take-profit fills from Phoenix history.
- **Seeker app:** a signed Android WebView shell that loads the live site, so updates need no new store release.
- **Tests:** 250 automated tests.

---

Bazaar is not an exchange and does not give advice.
