-- Bazaar's trade log (SPEC-ANALYTICS.md). Paste the whole file into the database's SQL editor and run it once. Running it again changes nothing.

-- Money. One row per wallet and transaction. Verified against the chain.
create table if not exists fills (
  signature          text not null,
  block_time         timestamptz not null,
  wallet             text not null,
  wallet_kind        text not null check (wallet_kind in ('external','privy')),
  good               text not null,          -- any Phoenix market
  side               text not null check (side in ('long','short')),
  kind               text not null check (kind in ('open','increase','partClose','close')),
  fill_type          text not null check (fill_type in ('market','limit','stopLoss','takeProfit','liquidation','exchange')),
  price              numeric(20,6) not null,
  size               numeric(28,10) not null,
  notional_usdc      numeric(20,6) not null,
  exchange_fee_usdc  numeric(20,6) not null default 0,
  builder_fee_usdc   numeric(20,6) not null default 0,
  trade_id           text not null,          -- signature of the fill that opened the trade
  check_level        text not null check (check_level in ('signature','amounts')),
  source             text not null check (source in ('browser','nightly')),
  routed             boolean not null default false,   -- carries Bazaar's builder account: certainly sent from Bazaar
  created_at         timestamptz not null default now(),
  primary key (signature, wallet)            -- Phoenix can close two players' trades in one transaction
);
-- Tables made before SPEC-UPDATE-1 allowed only three markets.
alter table fills drop constraint if exists fills_good_check;
create index if not exists fills_time on fills (block_time);
create index if not exists fills_wallet_time on fills (wallet, block_time);
create index if not exists fills_trade on fills (trade_id);

-- Behaviour. One row per trade. Partly reported by the browser.
create table if not exists trades (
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
  ending             text check (ending in ('packedUp','takeProfit','stopLoss','liquidated','exchange')),
  ending_confirmed   boolean not null default false,   -- true once the nightly check agrees
  updated_at         timestamptz not null default now()
);
create index if not exists trades_wallet on trades (wallet, opened_at);
create index if not exists trades_ended on trades (ended_at);

-- Where the nightly check has got to, per wallet.
create table if not exists wallet_sync (
  wallet             text primary key,
  first_seen         timestamptz not null default now(),
  last_synced_at     timestamptz
);

-- Admin sign-in.
create table if not exists admin_nonces (
  nonce              text primary key,
  wallet             text not null,
  expires_at         timestamptz not null,
  used               boolean not null default false
);
create table if not exists admin_logins (
  id                 bigserial primary key,
  wallet             text not null,
  ok                 boolean not null,
  signed             boolean not null,       -- the wallet really signed: anyone can type in an address
  at                 timestamptz not null default now()
);
create index if not exists admin_logins_wallet on admin_logins (wallet, at);

-- What Flight actually paid, typed in by the admin.
create table if not exists fee_receipts (
  id                 bigserial primary key,
  period_start       date not null,
  period_end         date not null,
  received_usdc      numeric(20,6) not null,
  note               text,
  entered_by         text not null,
  entered_at         timestamptz not null default now()
);

-- The Chief's news: headlines kept for a week, read by every player (SPEC-UPDATE-2.md). Never the full article.
create table if not exists news_items (
  id               bigserial primary key,
  provider         text not null,
  provider_item_id text not null,
  symbol           text not null,
  headline         text not null,
  summary          text,
  url              text not null,
  source_name      text not null,
  published_at     timestamptz not null,
  fetched_at       timestamptz not null default now(),
  unique (provider, provider_item_id, symbol)
);
create index if not exists news_items_symbol on news_items (symbol, published_at desc);
-- Who asked a provider, and when: one call per market and ten minutes, however many players there are.
create table if not exists news_fetch_log (
  symbol          text not null,          -- '*' for a feed about every coin
  provider        text not null,
  last_fetched_at timestamptz not null,
  last_status     text not null,          -- 'asking' | 'ok' | 'empty' | 'error'
  primary key (symbol, provider)
);
-- Markets on players' farms, so the scheduled job knows what to fetch. No wallet, no player.
create table if not exists news_watch (
  symbol        text primary key,
  last_asked_at timestamptz not null
);

-- Request limits shared by every server (src/server/limit.ts): a keyed hash of the caller, a count for the current minute. Rows older than two minutes are deleted.
create table if not exists rate_limits (
  key           text primary key,
  window_start  timestamptz not null,
  count         integer not null
);
create index if not exists rate_limits_window on rate_limits (window_start);

-- The World's last reading of the chain, shared by every server (src/world/chain.ts): one server reads Phoenix at a time, the rest serve this.
create table if not exists world_snapshot (
  id                smallint primary key check (id = 1),
  read_at           timestamptz,
  boats             jsonb,
  refreshing_until  timestamptz             -- a server is reading the chain until then
);
insert into world_snapshot (id) values (1) on conflict (id) do nothing;
