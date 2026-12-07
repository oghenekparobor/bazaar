// Server side: every open position on Phoenix, read straight from chain. A few small RPC reads, no crawler, no database.
// Phoenix keeps positions in two places: active traders share one buffer, everyone else's sit in their own account.
import "server-only";
import { decodeActiveTraderBuffer, decodeGlobalTraderIndex, decodeTrader } from "@ellipsis-labs/rise";
import { db, type Db } from "@/server/db";
import { PHOENIX_PROGRAM, phoenix, rpc } from "@/server/reads";
import { assetClassOf, type ListedMarket } from "@/engine/markets";
import { buildBoats, type MarketInfo, type RawAccount, type WatchedMarkets } from "./boats";
import type { WorldBoat } from "./types";

const TRADER_DISCRIMINATOR = "KWFJaW7WcAk=";
/** Trader account layout: entry count at 224, entries of 40 bytes from 240. */
const COUNT_AT = 224, ENTRIES_AT = 240, ENTRY = 40, MAX_ENTRIES = 12;
const CACHE_MS = 60_000;

type Encoded = { data: [string, string] };
const bytes = (a: Encoded) => new Uint8Array(Buffer.from(a.data[0], "base64"));

const count = (n: number) => {
  const b = Buffer.alloc(8);
  b.writeUInt32LE(n);
  return b.toString("base64");
};
/** A coin other than USDC held as margin: Phoenix counts it at a discount. */
interface SpotAsset {
  assetIndex: number;
  decimals: number;
  spot?: { perpMarketSymbol: string; minMarginDiscountBps: number };
}

/**
 * WORLD_MARKETS: which markets get boats. Default SOL,BTC,ETH (SPEC-UPDATE-3.md); "all" for every market the game draws.
 * A market of a kind the game does not draw (pre-IPO) is never watched.
 */
function watchedMarkets(list: ListedMarket[]): WatchedMarkets {
  const want = (process.env.WORLD_MARKETS || "SOL,BTC,ETH").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  const all = want.includes("ALL"), out: WatchedMarkets = new Map();
  for (const m of list) {
    const c = assetClassOf(m);
    if (c && (all || want.includes(m.symbol.toUpperCase()))) out.set(m.symbol, c);
  }
  return out;
}

async function readBoats(): Promise<WorldBoat[]> {
  const [ex, stats, spot, slot, listed] = await Promise.all([
    phoenix<{ keys: { globalTraderIndex: string[]; activeTraderBuffer: string[] }; markets: MarketInfo[] }>("/v1/view/exchange"),
    phoenix<{ markets: { symbol: string; mark_price: number }[] }>("/v1/markets/stats/latest"),
    phoenix<{ assets: SpotAsset[] }>("/v1/collateral/assets"),
    rpc<number>("getSlot", []),
    phoenix<ListedMarket[]>("/v1/view/exchange/markets"),
  ]);
  const readAt = Date.now();
  const marks = Object.fromEntries(stats.markets.map((m) => [m.symbol, Number(m.mark_price)]));
  const spotById = new Map(spot.assets.map((a) => [a.assetIndex, a]));
  const spotUsd = (index: number, balance: number | bigint) => {
    const a = spotById.get(index);
    return a?.spot ? (Number(balance) / 10 ** a.decimals) * (marks[a.spot.perpMarketSymbol] ?? 0) * (1 - a.spot.minMarginDiscountBps / 10_000) : 0;
  };
  const slotTime = (s: number) => readAt - Math.max(0, slot - s) * 400;

  const indexKeys = ex.keys.globalTraderIndex, bufferKeys = ex.keys.activeTraderBuffer;
  const [shared, ...own] = await Promise.all([
    rpc<{ value: Encoded[] }>("getMultipleAccounts", [[...indexKeys, ...bufferKeys], { encoding: "base64" }]),
    ...Array.from({ length: MAX_ENTRIES }, (_, i) =>
      rpc<{ pubkey: string; account: Encoded }[]>("getProgramAccounts", [PHOENIX_PROGRAM, {
        encoding: "base64",
        dataSlice: { offset: 0, length: ENTRIES_AT + ENTRY * (i + 1) },
        filters: [
          { memcmp: { offset: 0, bytes: TRADER_DISCRIMINATOR, encoding: "base64" } },
          { memcmp: { offset: COUNT_AT, bytes: count(i + 1), encoding: "base64" } },
        ],
      }])),
  ]);

  const buffers = shared.value.map(bytes);
  const active = decodeGlobalTraderIndex(buffers.slice(0, indexKeys.length)).entries;
  const entries = decodeActiveTraderBuffer(buffers.slice(indexKeys.length)).entries;
  const accounts = new Map<number, RawAccount>();
  for (const t of active) accounts.set(t.nodeIndex, { key: t.trader, authority: "", collateralUsd: Number(t.state.quoteLotCollateral) / 1e6, activeAt: null, positions: [] });
  for (const e of entries) {
    const a = accounts.get(e.id.traderId!);
    if (!a) continue;
    if (e.value.kind === "position") {
      const p = e.value.value.position;
      a.positions.push({ assetId: e.id.assetId, lots: Number(p.baseLotPosition), quoteUsd: Number(p.virtualQuoteLotPosition) / 1e6 });
    } else if (e.value.kind === "spotCollateral") a.collateralUsd += spotUsd(e.value.value.assetIndex, e.value.value.balance);
  }
  // Active traders: the wallet is only in the trader account.
  const holders = [...accounts.values()].filter((a) => a.positions.some((p) => p.lots));
  await Promise.all(Array.from({ length: Math.ceil(holders.length / 100) }, async (_, n) => {
    const part = holders.slice(n * 100, n * 100 + 100);
    const got = await rpc<{ value: (Encoded | null)[] }>("getMultipleAccounts", [part.map((a) => a.key), { encoding: "base64" }]);
    got.value.forEach((v, j) => {
      if (v) part[j].authority = decodeTrader(bytes(v)).authority;
    });
  }));

  const activeKeys = new Set<string>(active.map((t) => t.trader));
  for (const { pubkey, account } of own.flat()) {
    if (activeKeys.has(pubkey)) continue; // its own copy is out of date
    const t = decodeTrader(bytes(account));
    holders.push({
      key: pubkey, authority: t.authority, collateralUsd: Number(t.state.quoteLotCollateral) / 1e6 + t.spotCollaterals.reduce((n, c) => n + spotUsd(c.assetIndex, c.balance), 0), activeAt: slotTime(Number(t.sequenceNumber.lastUpdateSlot)),
      positions: t.positions.entries.map((p) => ({ assetId: Number(p.key), lots: Number(p.value.baseLotPosition), quoteUsd: Number(p.value.virtualQuoteLotPosition) / 1e6 })),
    });
  }
  return buildBoats(holders.filter((a) => a.authority), ex.markets, marks, watchedMarkets(listed), readAt);
}

type Reading = { at: number; boats: WorldBoat[] };
/** A server holds the turn to read the chain this long at most: longer than a request may run. */
const TURN_S = 45;
/** How often a server asks the database while another server holds the turn. */
const ASK_MS = 10_000;

/**
 * The shared reading, refreshed from the chain only by the server that takes the turn. The others, and any server
 * the database cannot help, serve what is there. Without a database, each server reads the chain itself.
 */
async function refresh(store: Db | null): Promise<Reading> {
  if (!store) return { boats: await readBoats(), at: Date.now() };
  type Row = { read_at: Date | null; boats: WorldBoat[] | null; mine: boolean };
  const rows = await store.query<Row>(
    `with turn as (
       update world_snapshot set refreshing_until = now() + make_interval(secs => $2)
       where id = 1 and (read_at is null or read_at < $1) and (refreshing_until is null or refreshing_until < now())
       returning 1)
     select read_at, boats, exists (select 1 from turn) as mine from world_snapshot where id = 1`,
    [new Date(Date.now() - CACHE_MS), TURN_S],
  ).then(
    (r) => r.rows,
    (e): Row[] => {
      // The database cannot help: read the chain as before, once a minute on this server.
      console.error("World snapshot:", e instanceof Error ? e.message : e);
      return [];
    },
  );
  const row = rows[0] as Row | undefined, shared = row?.boats && row.read_at ? { boats: row.boats, at: new Date(row.read_at).getTime() } : null;
  if (row && !row.mine && shared) return shared;
  try {
    const boats = await readBoats(), at = Date.now();
    if (row?.mine)
      await store
        .query("update world_snapshot set read_at = $1, boats = $2::jsonb, refreshing_until = null where id = 1", [new Date(at), JSON.stringify(boats)])
        .catch((e) => console.error("World snapshot not saved:", e instanceof Error ? e.message : e)); // the turn lapses on its own
    return { boats, at };
  } catch (e) {
    if (row?.mine) await store.query("update world_snapshot set refreshing_until = null where id = 1").catch(() => {});
    if (shared) {
      console.error("World refresh failed:", e instanceof Error ? e.message : e);
      return shared;
    }
    throw e;
  }
}

let cached: Reading | null = null, askAt = 0;
let reading: Promise<Reading> | null = null;

/**
 * Every open position, read from the chain at most once a minute across all servers. If a refresh fails, the last
 * reading stays, with its time on it.
 */
export async function worldBoats(store: Db | null = process.env.DATABASE_URL ? db : null): Promise<Reading> {
  const now = Date.now();
  if (cached && (now - cached.at < CACHE_MS || now < askAt)) return cached;
  reading ??= refresh(store).finally(() => (reading = null));
  try {
    const got = await reading;
    if (!cached || got.at >= cached.at) cached = got;
  } catch (e) {
    if (!cached) throw e;
    console.error("World refresh failed:", e instanceof Error ? e.message : e);
  }
  askAt = Date.now() + ASK_MS;
  return cached!;
}
