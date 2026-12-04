# Bazaar analytics spec: tracking traders and volume

Dec 3, 2026 · @Oghenekparobor

## Summary

This spec gives Bazaar its own record of who trades through it and how much. Each confirmed Live fill is reported to a serverless function on Vercel, checked against Solana, and saved to a Postgres database. A private admin page, opened by signing a message with an admin wallet, shows the numbers. Mixpanel sits beside it for the funnel and for Paper players.

**Three sources, three jobs**

| Question | Source of truth | Why |
| --- | --- | --- |
| Who traded through Bazaar, and how much? | Bazaar's own trade log in Postgres | Verified against the chain, and owned by Bazaar |
| How much did Bazaar actually earn? | Phoenix's Flight dashboard | It is where the money is paid |
| Where do players drop off, and do they return? | Mixpanel | Built for funnels and retention, and the only view of Paper players |

No one source is used for another's job. Browser events can be blocked or dropped, so they are never the record of money.

**How the documents fit**

- [Bazaar: implementation spec](https://claude.ai/artifact/FPsr3nM5x63A7jEyFDEq3q) (main): engines and scene.
- [Bazaar add-ons spec](https://claude.ai/artifact/XR7pbZU5JEz4YBZTHaaukc): the fill receipt this spec reports from.
- [Bazaar expansion spec](https://claude.ai/artifact/Gim7ntGxND8cwEbVX8Ffgv): the World service, which can share this database.
- [Bazaar spec: Town hall and Privy](https://claude.ai/artifact/3PmtC6EAgz1vAUF69aiMZC): the player's own records, read from Phoenix. Separate from this.
- [Bazaar revenue spec](https://claude.ai/artifact/Mjo5YahVcDkMfd7CKwuJ7m): the builder fee this spec counts and reconciles.
- **This spec:** analytics, steps 59 to 65. In the repo, save it as `SPEC-ANALYTICS.md`.

**What this changes in the other documents**

1. **Bazaar has a backend with secrets.** The main spec said everything runs in the browser. Trading still does. Tracking adds serverless functions, a database, and four server-side secrets. None of them is a wallet key and none can touch player funds.
2. **One database for everything server-side.** The expansion spec planned a key-value store for the World. Postgres can hold the World's rows too, so there is one store to set up and watch.
3. **The Helius key gets a server-side copy.** Verification runs on the server with its own key, kept out of the browser.
4. **The admin signs in with an admin wallet, not the builder wallet.** The revenue spec keeps the builder wallet offline. A separate list of admin addresses is used here.
5. **The Town hall is unaffected.** A player's records still come from Phoenix and their own device. This log is Bazaar's view of its business, never shown to players.

**Timing.** None of this is needed for the hackathon submission. It matters from the first real player. Steps 59 and 60 alone are enough to state real trader and volume numbers in a pitch.

## What is measured

Every number on the admin page has one definition, fixed here so it means the same thing next month.

| Number | Definition |
| --- | --- |
| Trader | A wallet with at least one saved Live fill in the period |
| New trader | A wallet whose first ever saved fill falls in the period |
| Returning trader | A wallet with a fill in the period and one before it |
| Fill | One execution: an open, an increase, a part close, or a close |
| Trade | One position from open to end. Counted by opens |
| Volume | The sum of position size in USDC across fills. Opening and closing both count, as on any exchange |
| Expected Bazaar fees | The sum of the builder fee across fills |
| Fees received | What the Flight dashboard paid, typed in by the admin |
| Stop-loss share | Trades that had a stop loss at any point, as a share of ended trades |
| Burned-down share | Trades that ended in liquidation, as a share of ended trades |
| High-leverage share | Trades opened above 10x, as a share of trades |
| Wallet type split | Any of the above, split by own wallet and Privy wallet |

**Rules for the numbers**

- **Live only.** Paper trades never enter the trade log. They are counted in Mixpanel.
- **Periods use UTC days.** Today, last 7 days, last 30 days, and a custom range.
- **Money figures come from `fills` only.** Behaviour figures, such as stop-loss share, come from `trades`, which is partly reported by the browser and marked as such.
- **Player health is shown beside volume, at the same size.** Burned-down share and high-leverage share are how Bazaar sees whether its players are being hurt. A month where volume and burn-downs rise together is a warning, not a success.

## How it works

A trade is reported after it confirms, checked on the server, and saved once. The player never waits on any of it.

```
Browser                          Vercel functions                 Outside
-------                          ----------------                 -------
trade confirms
  |-- POST /api/track ---------> validate shape
  |   (signature, details)       already saved? -> done
  |                              fetch transaction ------------> Helius (Solana)
  |                              signed by wallet? Phoenix?
  |                              insert into fills, trades ----> Postgres
  |<-- 202 accepted ------------
  |-- Mixpanel event ------------------------------------------> Mixpanel

                                 nightly /api/cron/reconcile
                                   known wallets -------------> Phoenix history
                                   add missing fills ---------> Postgres

Admin                            
-----
/admin: sign message
  |-- POST /api/admin/login ---> verify signature, check list
  |<-- session cookie ----------
  |-- GET /api/admin/* --------> check cookie, query ----------> Postgres
```

**Why a nightly check is not optional**

The browser only knows about fills the player's own action caused. Four kinds of fill happen with no tap from the player and often with the game closed:

| Fill | Who triggers it | How the log learns of it |
| --- | --- | --- |
| Stop loss closes the trade | Phoenix | Nightly check |
| Take profit closes the trade | Phoenix | Nightly check |
| Liquidation | Phoenix | Nightly check |
| A trap fills while the game is closed | Phoenix | Nightly check |

Without the nightly check, the log would miss a large share of closes and every burn-down, which are the numbers that matter most for player health.

**Parts**

| Part | Where |
| --- | --- |
| Reporter and retry queue | `src/analytics/report.ts`, in the browser |
| Tracking function | `src/app/api/track/route.ts` |
| Nightly check | `src/app/api/cron/reconcile/route.ts`, run by Vercel Cron |
| Admin sign-in and data routes | `src/app/api/admin/*` |
| Admin page | `src/app/admin/page.tsx` |
| Database access | `src/server/db.ts`, server only |
| Schema | `db/schema.sql` |

## Database

One hosted Postgres database, added to the Vercel project through its integrations so the connection string is set for the app automatically. Neon and Supabase both fit. This spec assumes Neon.

- **Connection:** the provider's pooled or serverless connection string, because serverless functions open many short connections.
- **Access:** plain SQL through one small server-only module. No ORM.
- **Schema changes:** `db/schema.sql` holds the full schema and is applied by hand from the provider's SQL editor.

```sql
-- Money. One row per execution. Verified against the chain.
create table fills (
  signature          text primary key,
  block_time         timestamptz not null,
  wallet             text not null,
  wallet_kind        text not null check (wallet_kind in ('external','privy')),
  good               text not null check (good in ('SOL','BTC','ETH')),
  side               text not null check (side in ('long','short')),
  kind               text not null check (kind in ('open','increase','partClose','close')),
  fill_type          text not null check (fill_type in ('market','limit','stopLoss','takeProfit','liquidation')),
  price              numeric(20,6) not null,
  size               numeric(28,10) not null,
  notional_usdc      numeric(20,6) not null,
  exchange_fee_usdc  numeric(20,6) not null default 0,
  builder_fee_usdc   numeric(20,6) not null default 0,
  trade_id           text not null,          -- signature of the fill that opened the trade
  check_level        text not null check (check_level in ('signature','amounts')),
  source             text not null check (source in ('browser','nightly')),
  created_at         timestamptz not null default now()
);
create index fills_time on fills (block_time);
create index fills_wallet_time on fills (wallet, block_time);
create index fills_trade on fills (trade_id);

-- Behaviour. One row per trade. Partly reported by the browser.
create table trades (
  trade_id           text primary key,       -- signature of the opening fill
  wallet             text not null,
  wallet_kind        text not null,
  good               text not null,
  side               text not null,
  opened_at          timestamptz not null,
  ended_at           timestamptz,
  leverage_at_open   numeric(8,2),
  workers            smallint,
  had_stop_loss      boolean not null default false,
  had_take_profit    boolean not null default false,
  copied_from        text,
  ending             text check (ending in ('packedUp','takeProfit','stopLoss','liquidated')),
  ending_confirmed   boolean not null default false,   -- true once the nightly check agrees
  updated_at         timestamptz not null default now()
);
create index trades_wallet on trades (wallet, opened_at);

-- Where the nightly check has got to, per wallet.
create table wallet_sync (
  wallet             text primary key,
  first_seen         timestamptz not null default now(),
  last_synced_at     timestamptz
);

-- Admin sign-in.
create table admin_nonces (
  nonce              text primary key,
  wallet             text not null,
  expires_at         timestamptz not null,
  used               boolean not null default false
);
create table admin_logins (
  id                 bigserial primary key,
  wallet             text not null,
  ok                 boolean not null,
  at                 timestamptz not null default now()
);

-- What Flight actually paid, typed in by the admin.
create table fee_receipts (
  id                 bigserial primary key,
  period_start       date not null,
  period_end         date not null,
  received_usdc      numeric(20,6) not null,
  note               text,
  entered_by         text not null,
  entered_at         timestamptz not null default now()
);
```

**Rules**

- **The signature is the key.** The same fill can be reported any number of times and is saved once.
- **`trade_id` ties fills to a trade.** It is the signature of the fill that opened the position.
- **Code uses trading words,** as the correction document requires: `stopLoss`, `liquidated`, `builder_fee`.
- **Nothing personal beyond the wallet address.** No IP addresses, no emails, no device details.
- **Backups:** the provider's automatic backups are switched on. The raw rows can also be exported from the admin page.

## Tracking function

`POST /api/track` receives a report from the browser after a Live action confirms. It trusts the chain, not the request.

**Request**

```ts
type TrackRequest =
  | {
      type: "fill";
      signature: string;                 // Solana transaction signature
      wallet: string;
      walletKind: "external" | "privy";
      good: "SOL" | "BTC" | "ETH";
      side: "long" | "short";
      kind: "open" | "increase" | "partClose" | "close";
      fillType: "market" | "limit";
      price: number; size: number; notionalUsdc: number;
      exchangeFeeUsdc: number; builderFeeUsdc: number;
      tradeId: string;                   // signature of the opening fill
    }
  | {
      type: "trade";
      tradeId: string; wallet: string; walletKind: "external" | "privy";
      good: "SOL" | "BTC" | "ETH"; side: "long" | "short";
      leverageAtOpen?: number; workers?: 1 | 2 | 3;
      hadStopLoss?: boolean; hadTakeProfit?: boolean;
      copiedFrom?: string | null;
      ending?: "packedUp" | "takeProfit" | "stopLoss" | "liquidated";
    };
```

**What the function does with a fill, in order**

1. **Shape check.** Reject anything that is not a well-formed request: field types, a valid base58 signature and wallet, sane number ranges. Cost: nothing.
2. **Rate check.** At most 30 requests a minute per wallet. Over that, answer 429.
3. **Already saved?** If the signature is in `fills`, answer 200 and stop. No chain call.
4. **Fetch the transaction** from Solana through Helius, using the server-side key.
5. **Verify.** The transaction exists and succeeded. The wallet named is one of its signers. It calls the Phoenix program. Its block time is within the last 7 days.
6. **Save** the row with `check_level = 'signature'` and `source = 'browser'`, using the transaction's own block time. Insert with `on conflict do nothing`.
7. **Register the wallet** in `wallet_sync` if it is new.
8. **Answer 202.**

**What a `trade` report does**

- Upserts the `trades` row. A report is accepted only if its `tradeId` matches a fill already saved for that wallet, so behaviour cannot be reported for trades that never happened.
- Fields only ever move forward: `had_stop_loss` can turn true but not back to false, and `ending` is written once.

**Check levels**

| Level | Means | Set by |
| --- | --- | --- |
| `signature` | The transaction is real, succeeded, was signed by this wallet, and touched Phoenix. Amounts are as the browser reported | The tracking function |
| `amounts` | Price, size, and fees have been matched to Phoenix's own history for the wallet | The nightly check |

The admin page shows what share of volume is still at `signature` level. In normal running that is one day's worth.

**In the browser**

- The reporter is called from one place: where the engine emits a new fill receipt, and where a trade's stop loss, take profit, or ending changes.
- **Fire and forget.** The game does not await the call, show its result, or change anything if it fails.
- **Retry queue.** A failed report is kept on the device and retried on the next load and every 60 seconds, for up to 7 days and up to 100 reports.
- **Live only.** Paper mode never calls this function.

**Answers**

| Status | When |
| --- | --- |
| 202 | Saved, or accepted |
| 200 | Already saved |
| 400 | Bad shape |
| 422 | The transaction does not exist, failed, is not signed by the wallet, or is not a Phoenix transaction |
| 429 | Too many requests |
| 503 | Helius or the database is unavailable. The browser retries later |

## Nightly check

Once a day a scheduled function reads Phoenix's history for wallets Bazaar already knows and fills in what the browser could not report.

- **Schedule:** Vercel Cron, daily at 03:00 UTC, calling `/api/cron/reconcile`.
- **Protected:** the route accepts only requests carrying the `CRON_SECRET` header that Vercel sends.
- **Which wallets:** those in `wallet_sync` with a fill in the last 14 days, or with a trade that has not ended, oldest `last_synced_at` first, up to 200 a run.

**For each wallet**

1. Read Phoenix trade history since `last_synced_at`.
2. **Confirm amounts.** For each fill already in `fills`, compare price, size, and fees with Phoenix's figures. Where they agree, set `check_level = 'amounts'`. Where they differ, overwrite with Phoenix's figures and log the difference.
3. **Add missing fills that belong to Bazaar.** A fill belongs to Bazaar when its position was opened by a fill already in the table. Insert it with `source = 'nightly'`, the right `fill_type` (stop loss, take profit, liquidation, limit), and the same `trade_id`.
4. **Close out trades.** When a position has ended, set `ended_at`, set `ending` from the last fill's type, and set `ending_confirmed = true`.
5. Update `last_synced_at`.

**The ownership rule, and why it is written this way**

- A player can trade on Phoenix directly with the same wallet. Those trades are not Bazaar's and must not be counted.
- Phoenix's docs do not say whether public history marks which fills came through a builder. Until revenue-spec step 53 answers that, a trade counts as Bazaar's only if its opening fill was reported by the game and verified.
- If Phoenix does mark builder fills, the rule becomes simpler and stronger: count every fill that carries Bazaar's builder authority. The nightly check could then rebuild the whole log from the chain.

**Limits**

- A run that cannot finish in the function's time limit stops cleanly and continues with the next wallets the following night. Nothing is half-written, because each wallet is one database transaction.
- Phoenix or Helius being unavailable skips that wallet without changing `last_synced_at`.
- The job reads only public data and writes only to Bazaar's own database.

## Admin sign-in

The admin page is opened by proving control of an admin wallet. The proof is a signed message, and it is checked on the server. A wallet address shown in a browser is only a claim, and a comparison done in browser code can be skipped by anyone.

**Who is an admin**

- A server-side setting, `ADMIN_WALLETS`, holds a comma-separated list of wallet addresses.
- It has no `NEXT_PUBLIC_` prefix. The browser never learns who the admins are.
- **Not the builder wallet.** The revenue spec keeps that wallet offline and uses it only to register, claim, and withdraw. An everyday wallet belongs on this list.
- **Not a Privy wallet.** Admin wallets are external wallets.
- Adding or removing an admin is one edit to the setting and a redeploy.

**The sign-in**

1. The admin opens `/admin`, connects a wallet, and presses Sign in.
2. The page calls `GET /api/admin/nonce?wallet=...`. The server creates a random one-time code, stores it in `admin_nonces` with a 5-minute life, and returns the message to sign.
3. The wallet signs the message. This costs nothing and moves nothing.
4. The page calls `POST /api/admin/login` with the wallet, the code, and the signature.
5. The server checks, in this order: the code exists, is unused, is not expired, and was issued to this wallet. The signature is a valid ed25519 signature of that exact message by that wallet. The wallet is in `ADMIN_WALLETS`.
6. The server marks the code used, records the attempt in `admin_logins`, and sets the session cookie.

**The message that is signed**

```
Bazaar admin sign-in
Site: <the site's own domain>
Wallet: <address>
Code: <nonce>
Issued: <UTC time>
This signs you in to the Bazaar admin page. It is not a transaction and costs nothing.
```

The site's domain is inside the message and checked by the server, so a signature collected on another site cannot be replayed here.

**The session**

| Property | Value |
| --- | --- |
| Cookie | `bazaar_admin`, a signed token holding the wallet and expiry |
| Signed with | `ADMIN_SESSION_SECRET`, a server-side setting |
| Flags | HttpOnly, Secure, SameSite Strict |
| Lifetime | 12 hours, then a fresh signature is needed |
| Sign out | `POST /api/admin/logout` clears it |

**Rules**

- **Every `/api/admin/*` data route checks the cookie itself,** and checks again that the wallet is still in `ADMIN_WALLETS`. Removing a wallet from the list locks it out at once, even with a live cookie.
- **Without a valid session, data routes answer 404,** the same as a route that does not exist.
- **`/admin` shows only a Connect and Sign in button** to a visitor without a session. No numbers, no labels that describe what is behind it, and no link to it anywhere in the game.
- **Failed attempts are recorded** with the wallet that tried. Five failures from one wallet in ten minutes pause sign-in for that wallet for an hour.
- **Wallets that cannot sign messages** are not supported for admin sign-in. Use one that can.

## Admin page

One page, read from the database through the admin routes. It answers three questions: how much, who, and are players all right.

| Section | Shows | Route |
| --- | --- | --- |
| Headline | For today, 7 days, 30 days: traders, new traders, trades, fills, volume, expected Bazaar fees | `GET /api/admin/summary` |
| Trend | Daily volume and daily traders for the chosen range, as two line charts | `GET /api/admin/daily` |
| Breakdown | Volume and trades by farm, by long and short, by wallet type, by fill type | `GET /api/admin/breakdown` |
| Player health | Stop-loss share, burned-down share, high-leverage share, each with its trend | `GET /api/admin/health` |
| Traders | Wallet, volume, trades, burn-downs, first seen, last seen. Sortable, 50 a page | `GET /api/admin/traders` |
| Reconciliation | Expected fees by month beside fees received, and the difference | `GET` and `POST /api/admin/receipts` |
| Data quality | Share of volume not yet matched to Phoenix, and when the nightly check last ran | `GET /api/admin/quality` |
| Export | CSV of `fills` or `trades` for a date range | `GET /api/admin/export` |

- **All routes take `from` and `to`** as UTC dates.
- **Read-only, with one exception.** Reconciliation lets the admin add a row to `fee_receipts`. Nothing in `fills` or `trades` can be edited or deleted from the page.
- **A trader row links to that wallet's public record,** the same view any player gets by visiting the farm in the World.
- **Health sits directly under the headline,** above the trend charts.
- **Layout:** plain and dense. This page is a tool, not part of the game, and carries none of the game's art.

**The queries behind the headline**

```sql
-- traders, fills, volume, expected fees in a range
select count(distinct wallet)        as traders,
       count(*)                      as fills,
       sum(notional_usdc)            as volume_usdc,
       sum(builder_fee_usdc)         as expected_fees_usdc
from fills
where block_time >= $1 and block_time < $2;

-- new traders in a range
select count(*) from (
  select wallet, min(block_time) as first_fill from fills group by wallet
) f where first_fill >= $1 and first_fill < $2;

-- player health in a range
select count(*) filter (where had_stop_loss)::float / nullif(count(*), 0)            as stop_loss_share,
       count(*) filter (where ending = 'liquidated')::float / nullif(count(*), 0)    as burned_down_share
from trades
where ended_at >= $1 and ended_at < $2;
```

**Reconciliation, step by step**

1. Once a month, read the amounts on the Flight dashboard.
2. Enter the period and the amount received on the admin page.
3. The page shows expected against received. A small gap is normal, because stop loss and take profit fees arrive a day late. A gap over 5% for a closed month is investigated.

## Mixpanel

Mixpanel answers the questions the trade log cannot: what players do before they trade, what Paper players do, and whether people come back. It is never used for money figures.

- **Plan:** Mixpanel's Free plan allows up to 1M events a month. On reaching the limit it blocks viewing reports until the next month or an upgrade, so the event list is kept short on purpose.
- **Setting:** `NEXT_PUBLIC_MIXPANEL_TOKEN`. A project token is meant to be public.
- **Module:** `src/analytics/product.ts` exposes one `track(event, props)` function. Nothing else in the app imports Mixpanel.

**The events**

| Event | Sent when | Properties |
| --- | --- | --- |
| `game_opened` | The scene loads | `mode` |
| `farm_selected` | A farm's panel opens | `good` |
| `trade_opened` | A trade opens, Paper or Live | `mode`, `good`, `side`, `workers`, `coins_bucket`, `had_stop_loss`, `had_take_profit`, `is_copy`, `wallet_kind` |
| `trade_ended` | A trade ends | `mode`, `good`, `side`, `workers`, `ending`, `result_bucket`, `duration_bucket` |
| `stop_loss_set` | Bulls are stationed | `mode`, `when` (before or during) |
| `take_profit_set` | A bell is hung | `mode`, `when` |
| `margin_added` | A fence is built | `mode` |
| `mode_switched` | Paper to Live or back | `to` |
| `connect_shown` | The connect screen opens | none |
| `wallet_connected` | A wallet connects | `wallet_kind`, `wallet_name` |
| `coins_loaded` | A deposit confirms | `amount_bucket`, `is_first` |
| `coins_taken_home` | A withdrawal confirms | `amount_bucket` |
| `world_opened` | The World opens | none |
| `trader_visited` | A farm in the World is opened | none |
| `copy_started` | Copy this harvest is pressed | `mode` |
| `town_hall_opened` | The Town hall opens | `tab` |
| `guard_triggered` | A one-tap safety limit steps in | `which` |
| `error_shown` | The player sees an error | `code` |

**Buckets, not amounts**

- Amounts go to Mixpanel as ranges: under 10, 10 to 50, 50 to 250, 250 to 1,000, over 1,000 USDC.
- Results go as: large loss, loss, flat, profit, large profit.
- Exact amounts live only in Bazaar's own database.

**Sent with every event** (`src/analytics/visitor.ts`)

- `mp_country_code`, `device_type`, `$os`, `$browser`, `$browser_version`, `$screen_width`, `$screen_height`, `language`.
- `$initial_referring_domain` and any `utm_` tags, kept from the first visit.
- Never the region, the city, or the page's full address, which can hold a wallet.

**Who is who**

- Before a wallet connects, Mixpanel's own anonymous device ID is used.
- On connect, the player is identified by a hash: the first 32 hex characters of SHA-256 of `bazaar:` plus the wallet address. Mixpanel joins the anonymous history to it.
- The raw wallet address is never sent to Mixpanel. The admin page can compute the same hash to look one player up.

**Funnels to build in Mixpanel on day one**

1. `game_opened`, then `trade_opened` in Paper, then `mode_switched` to Live, then `wallet_connected`, then `coins_loaded`, then `trade_opened` in Live.
2. `connect_shown`, then `wallet_connected`, split by `wallet_kind`.
3. `world_opened`, then `trader_visited`, then `copy_started`, then `trade_opened` with `is_copy`.
4. Retention: players with a `trade_opened` who return within 1, 7, and 30 days.

**Rules**

- **Automatic capture of every click is off,** and so is session replay. Replay would record balances and addresses.
- **Sent after the fact.** An event fires after the thing it describes has happened, and a failure to send is ignored.
- **Never send:** wallet addresses, transaction signatures, exact amounts, email addresses, or anything from Privy.
- **A player can turn it off.** Settings has `Share anonymous usage data`, on by default. Off means no Mixpanel calls at all.
- **Price ticks and animation frames are never events.**

## Privacy and security

**What is stored, and where**

| Data | Bazaar's database | Mixpanel |
| --- | --- | --- |
| Wallet address | Yes | No, a hash only |
| Transaction signatures | Yes | No |
| Exact trade amounts and fees | Yes | No, ranges only |
| Which features a player used | No | Yes |
| Paper activity | No | Yes |
| IP address | No | Not recorded. Mixpanel's own location lookup is off (`ip=0`) |
| Country | No | Yes, two letters, worked out by Vercel from the connection (`/api/country`) |
| Device type, browser, system, screen size, language | No | Yes |
| The site and campaign that first brought the player | No | Yes, the site's name only |
| Email from a Privy sign-in | No | No |
| Seed phrases or private keys | Never, anywhere | Never |

**What players are told**

A short privacy note, linked from Settings and from the connect screen:

- Bazaar keeps a record of Live trades made through the game: the wallet, the trade, and the fees. These are already public on Solana.
- Bazaar uses usage data to see which parts of the game work, with the country, device, browser, language and the site the player came from. It can be switched off in Settings.
- Bazaar never has access to your funds, your keys, or your email.
- Bazaar does not sell data or show your activity to other players.

**Secrets, all server-side**

| Setting | Used for |
| --- | --- |
| `DATABASE_URL` | The Postgres connection |
| `HELIUS_API_KEY` | Fetching transactions for verification |
| `ADMIN_WALLETS` | Who may sign in to the admin page |
| `ADMIN_SESSION_SECRET` | Signing the admin session cookie |
| `CRON_SECRET` | Proving the nightly call came from Vercel |

- **None of these has a `NEXT_PUBLIC_` prefix.** A unit test fails the build if any of these names appears in browser code.
- **None of them is a wallet key.** The worst case of a leak is that someone reads or writes analytics rows. No player funds and no Bazaar income can be moved with any of them.
- **Database access is server-only.** `src/server/db.ts` is imported only by route handlers.

**Abuse and failure**

| Threat | Defence |
| --- | --- |
| Fake volume posted to `/api/track` | Every fill is checked on Solana, and must be signed by the wallet named |
| Replaying a real signature | The signature is the primary key |
| Flooding the endpoint | Shape and duplicate checks before any chain call, and a per-wallet rate limit |
| Reading analytics without permission | Server-side session on every admin route, and a 404 without one |
| A signature phished on another site | The signed message names this site's domain and a one-time code |
| Database outage | Trading is unaffected, reports queue in the browser, the nightly check fills the gap |

**One limit to be honest about.** A wallet address tied to behaviour is personal data in many places, even though the address is public. This spec keeps what is collected small and says so to players. It is not a legal review. Get advice on data protection rules where your players live before growing beyond a demo.

## Build steps

Seven steps, numbered 59 to 65 to continue from the revenue spec. One step at a time, each with its own prompt or directions from Claude in chat.

| # | Step | Owner | Done when |
| --- | --- | --- | --- |
| 59 | Database setup: add Postgres to the Vercel project, apply `db/schema.sql`, add the five server-side settings, add `src/server/db.ts` and the test that keeps secrets out of browser code | Oghenekparobor with click-by-click directions, Claude Code | A test route reads `select 1` on the deployed site, and the secrets test passes |
| 60 | Tracking: `/api/track` for fills, verification through Helius, duplicate handling, rate limit, the browser reporter and retry queue, with tests | Claude Code | One Live trade produces two rows in `fills`. Sending it again adds none. A made-up signature gets 422 |
| 61 | Trades: the `trade` report, the `trades` table rules, reporting stop loss, take profit, copy, and ending from the game | Claude Code | A trade with bulls stationed shows `had_stop_loss = true`, and a report for an unknown trade is refused |
| 62 | Nightly check: `/api/cron/reconcile`, the ownership rule, amount confirmation, missing fills, trade endings, the Vercel Cron entry | Claude Code, Oghenekparobor | A trade closed by its stop loss overnight appears the next day with `fill_type = 'stopLoss'` and `ending_confirmed = true` |
| 63 | Admin sign-in: nonce, login, session cookie, logout, lockout, login record | Claude Code | An admin wallet gets in. Another wallet gets nothing. A data route without a session answers 404 |
| 64 | Admin page: the eight sections, their routes, charts, reconciliation entry, CSV export | Claude Code | Every headline number matches the same query run by hand in the database |
| 65 | Mixpanel: create the project, add the token, `product.ts`, the eighteen events, hashed identity, the Settings switch, the privacy note | Oghenekparobor, Claude Code | The first funnel shows a full run from `game_opened` to a Live `trade_opened`, and switching the setting off stops all calls |

**Order and dependencies**

- Step 59 comes first. Steps 60 to 64 all need the database.
- Step 60 needs Live fill receipts, from add-ons step 25. It works with or without the builder fee: the fee column is simply zero until revenue step 56.
- Step 62 should wait for revenue step 53, which says whether Phoenix marks builder fills. The answer decides how the ownership rule is written.
- Step 63 must pass before step 64 is deployed. An admin page without its gate is never put on the public site.
- Step 65 is independent of the database and can be done at any time.
- Commit after every passed step.

**The smallest useful version**

1. Steps 59 and 60: a verified record of every trade the player taps.
2. Step 63 and the Headline section of step 64: a gated page with traders and volume.
3. Step 65 with the first six events only.

That version undercounts closes by stop loss, take profit, and liquidation until step 62 is built. Say so on the page.

## Open questions, risks, and cut order

**To settle before or during the build**

- [ ] Does Phoenix's public trade history carry the transaction signature for each fill, so browser reports can be matched one to one?
- [ ] Does Phoenix mark which fills came through a builder? Revenue step 53 asks this. It decides the ownership rule.
- [ ] Can the price, size, and fee of a fill be read from the transaction itself, or only from Phoenix's history?
- [ ] What does the Vercel plan in use allow for scheduled functions and function run time? The nightly check needs one daily run. The World service in the expansion spec wants runs far more often.
- [ ] What do the database provider's free limits allow in rows, storage, and connections?
- [ ] How many Helius calls does verification add per day at the expected number of trades?

**Risks**

| Risk | Effect | Response |
| --- | --- | --- |
| Browser reports are blocked or lost | Opens and manual closes are missed | The retry queue, and the nightly check once builder marking is confirmed |
| The ownership rule miscounts | Trades made directly on Phoenix are counted, or Bazaar's are missed | Count only trades whose opening fill was verified, until builder marking is confirmed |
| The admin gate is built wrong | Player data is exposed | Server-side check on every route, tested in step 63 before step 64 ships |
| A secret leaks | Analytics rows can be read or written | No secret can move funds. Rotate the setting and redeploy |
| The log disagrees with Flight | Income cannot be trusted | Monthly reconciliation, and Flight wins any disagreement about money |
| Chasing volume | The game drifts toward pushing trades | Player health sits beside volume on the page, and the revenue spec's rules stand |
| Mixpanel limit reached | Reports are blocked until the next month | Eighteen events, no automatic capture, no per-tick events |
| Data protection rules | Legal exposure | Collect little, say what is collected, offer the switch, and get advice before growing |

**Cut order if time is short**

1. The Data quality and Breakdown sections.
2. Charts. Keep the tables.
3. The `trades` table and player health. Keep `fills`.
4. Mixpanel events beyond the first six.

Never cut: verification on the server, the signature as the key, the server-side admin gate, and the rule that tracking can never block or delay a trade.

## Sources

- [Bazaar revenue spec: the builder fee](https://claude.ai/artifact/Mjo5YahVcDkMfd7CKwuJ7m)
- [Bazaar expansion spec](https://claude.ai/artifact/Gim7ntGxND8cwEbVX8Ffgv)
- [Phoenix docs index](https://docs.phoenix.trade/llms.txt)
- [Phoenix docs: Builder codes overview](https://docs.phoenix.trade/builder-codes.md)
- [Phoenix docs: History export](https://docs.phoenix.trade/history-export.md)
- [Mixpanel docs: Pricing plans](https://docs.mixpanel.com/docs/admin/pricing-plans)
