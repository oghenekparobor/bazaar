// What moves at sea besides boats (SPEC-UPDATE-4.md Part A, and the sea's weather). Server only.
// Whales: the latest fills of each watched market, grouped by transaction. The threshold is the top 1% of those
// orders (the latest 1,000 fills, a few hours of trading), never under the floor. Liquidations never count.
// Weather: each market's 1-minute candles for the last 3 hours. Both are kept for a minute per server instance.
import "server-only";

import { phoenix, rpc } from "@/server/reads";
import { worldBoats } from "./chain";
import type { MarketWeather, WhaleSighting } from "./types";
import { weatherOf, type Minute } from "./weather";
import { groupFills, whaleThreshold, whaleTier, WHALE_FLOOR_USDC, WHALE_MAX_AGE_MS, type Fill } from "./whales";

const KEEP_MS = 60_000;

/** The markets that have boats: WORLD_MARKETS, or for "all" every market at sea right now. */
async function watched(): Promise<string[]> {
  const want = (process.env.WORLD_MARKETS || "SOL,BTC,ETH").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  if (!want.includes("ALL")) return want;
  const { boats } = await worldBoats();
  return [...new Set(boats.map((b) => b.symbol))].slice(0, 12);
}

/** One after another: Phoenix allows a short burst, then about one request a second. */
async function each<T>(symbols: string[], read: (s: string) => Promise<T>): Promise<Map<string, T>> {
  const out = new Map<string, T>();
  for (const s of symbols) {
    try {
      out.set(s, await read(s));
    } catch (e) {
      console.error(`Sea ${s}:`, e instanceof Error ? e.message : e);
    }
  }
  return out;
}

function kept<T>(read: () => Promise<T>) {
  let last: { at: number; value: T } | null = null, running: Promise<T> | null = null;
  return async (): Promise<T> => {
    if (last && Date.now() - last.at < KEEP_MS) return last.value;
    running ??= read()
      .then((value) => ((last = { at: Date.now(), value }), value))
      .finally(() => (running = null));
    return running;
  };
}

// ---------- whales ----------

interface FillRow {
  baseQty: string;
  price: string;
  timestamp: string | number;
  transactionSignature: string;
  instructionType?: string;
}

const enabled = () => process.env.WORLD_WHALES_ENABLED !== "false";
const floor = () => Number(process.env.WORLD_WHALE_FLOOR_USDC) || WHALE_FLOOR_USDC;

/** The trader behind a transaction: its fee payer. Looked up once per whale, kept for its life. */
const signers = new Map<string, string | null>();
async function signerOf(signature: string): Promise<string | null> {
  if (signers.has(signature)) return signers.get(signature)!;
  let who: string | null = null;
  try {
    const tx = await rpc<{ transaction: { message: { accountKeys: (string | { pubkey: string })[] } } } | null>("getTransaction", [
      signature,
      { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "confirmed" },
    ]);
    const k = tx?.transaction.message.accountKeys[0];
    who = typeof k === "string" ? k : (k?.pubkey ?? null);
  } catch {
    who = null;
  }
  signers.set(signature, who);
  if (signers.size > 500) signers.delete(signers.keys().next().value!);
  return who;
}

export const seaWhales = kept(async (): Promise<WhaleSighting[]> => {
  if (!enabled()) return [];
  const now = Date.now(), symbols = await watched();
  const rows = await each(symbols, (s) => phoenix<{ data: FillRow[] }>(`/v1/trades/${encodeURIComponent(s)}/fills?limit=1000`));
  const out: WhaleSighting[] = [];
  for (const [symbol, r] of rows) {
    const fills: Fill[] = r.data.map((f) => ({
      signature: f.transactionSignature,
      baseQty: Number(f.baseQty),
      price: Number(f.price),
      at: typeof f.timestamp === "number" ? f.timestamp : Date.parse(f.timestamp),
      liquidation: (f.instructionType ?? "").startsWith("Liquidate"),
    }));
    const orders = groupFills(fills), threshold = whaleThreshold(orders.map((o) => o.notionalUsdc), floor());
    for (const o of orders) {
      const tier = whaleTier(o.notionalUsdc, threshold);
      if (!tier || now - o.at > WHALE_MAX_AGE_MS) continue;
      out.push({ id: o.signature, symbol, notionalUsdc: o.notionalUsdc, avgPrice: o.avgPrice, side: o.side, tier, thresholdUsdc: threshold, authority: null, at: o.at, readAt: now });
    }
  }
  for (const w of out) w.authority = await signerOf(w.id);
  return out.sort((a, b) => b.at - a.at).slice(0, 20);
});

// ---------- weather ----------

export const seaWeather = kept(async (): Promise<MarketWeather[]> => {
  const now = Date.now(), symbols = await watched();
  const rows = await each(symbols, (s) =>
    phoenix<{ time: number; markOpen: number; markHigh: number; markLow: number; markClose: number }[]>(
      `/v1/candles/${encodeURIComponent(s)}?timeframe=1m&startTime=${now - 3 * 3_600_000}&endTime=${now}`,
    ),
  );
  const out: MarketWeather[] = [];
  for (const [symbol, r] of rows) {
    const minutes: Minute[] = r
      .map((c) => ({ time: c.time, open: c.markOpen, high: c.markHigh, low: c.markLow, close: c.markClose }))
      .filter((c) => c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0)
      .sort((a, b) => a.time - b.time);
    const w = weatherOf(symbol, minutes, now);
    if (w) out.push(w);
  }
  return out;
});
