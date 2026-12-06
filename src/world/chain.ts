// Server side: every open position on Phoenix, read straight from chain. A few small RPC reads, no crawler, no database.
// Phoenix keeps positions in two places: active traders share one buffer, everyone else's sit in their own account.
import "server-only";
import { decodeActiveTraderBuffer, decodeGlobalTraderIndex, decodeTrader } from "@ellipsis-labs/rise";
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

let cached: { at: number; boats: WorldBoat[] } | null = null;
let reading: Promise<WorldBoat[]> | null = null;

/** Every open position, read at most once a minute. If a refresh fails, the last reading stays, with its time on it. */
export async function worldBoats(): Promise<{ at: number; boats: WorldBoat[] }> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached;
  reading ??= readBoats().finally(() => (reading = null));
  try {
    const boats = await reading;
    if (!cached || boats[0]?.readAt !== cached.boats[0]?.readAt) cached = { at: Date.now(), boats };
  } catch (e) {
    if (!cached) throw e;
    console.error("World refresh failed:", e instanceof Error ? e.message : e);
  }
  return cached!;
}
