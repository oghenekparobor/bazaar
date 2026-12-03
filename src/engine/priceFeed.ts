// Live mark prices from the Phoenix public API (no auth, no key).
// One WebSocket for all goods (channel marketStatsV2, ~1 msg/s), REST for candles and max leverage.
// Verified in Spike A (step 2): symbols "SOL" | "BTC" | "ETH", CORS open.

import { change } from "./math";
import { GOODS, type Candle, type Good, type PriceFeed, type PriceTick, type Side } from "./types";

export const DEFAULT_API_URL = "https://perp-api.phoenix.trade";
const WINDOW_MS = 60_000;
const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 10_000;

/** Rolling window of marks; change60s compares now with the oldest sample at most 60 s old. */
export class PriceWindow {
  private samples: { at: number; mark: number }[] = [];

  constructor(private readonly windowMs = WINDOW_MS) {}

  push(at: number, mark: number): number {
    this.samples.push({ at, mark });
    // Keep the newest sample that is at least windowMs old as the baseline, drop older ones.
    while (this.samples.length > 1 && at - this.samples[1].at >= this.windowMs) this.samples.shift();
    return change(mark, this.samples[0].mark);
  }
}

type WsLike = Pick<WebSocket, "send" | "close"> & {
  onopen: ((ev: Event) => void) | null;
  onmessage: ((ev: MessageEvent) => void) | null;
  onclose: ((ev: CloseEvent) => void) | null;
  onerror: ((ev: Event) => void) | null;
};

export interface PhoenixPriceFeedOptions {
  apiUrl?: string;
  createSocket?: (url: string) => WsLike;
  fetchFn?: typeof fetch;
  now?: () => number;
}

export class PhoenixPriceFeed implements PriceFeed {
  private readonly apiUrl: string;
  private readonly createSocket: (url: string) => WsLike;
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;

  private socket: WsLike | null = null;
  private reconnectDelay = RECONNECT_MIN_MS;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Map<Good, Set<(t: PriceTick) => void>>();
  private readonly windows = new Map<Good, PriceWindow>();
  private readonly latestTicks = new Map<Good, PriceTick>();
  private readonly markets = new Map<Good, Promise<MarketJson>>();

  constructor(opts: PhoenixPriceFeedOptions = {}) {
    this.apiUrl = (opts.apiUrl ?? DEFAULT_API_URL).replace(/\/$/, "");
    this.createSocket = opts.createSocket ?? ((url) => new WebSocket(url));
    this.fetchFn = opts.fetchFn ?? ((...args) => fetch(...args));
    this.now = opts.now ?? Date.now;
    for (const g of GOODS) {
      this.listeners.set(g, new Set());
      this.windows.set(g, new PriceWindow());
    }
  }

  subscribe(good: Good, listener: (t: PriceTick) => void): () => void {
    this.listeners.get(good)!.add(listener);
    const last = this.latestTicks.get(good);
    if (last) listener(last);
    this.ensureSocket();
    return () => {
      this.listeners.get(good)!.delete(listener);
      if (this.listenerCount() === 0) this.disconnect();
    };
  }

  /** Last tick seen for a good, or null before the first one. */
  latest(good: Good): PriceTick | null {
    return this.latestTicks.get(good) ?? null;
  }

  async getCandles(good: Good, minutes: number): Promise<Candle[]> {
    const endTime = this.now();
    const startTime = endTime - minutes * 60_000;
    const url = `${this.apiUrl}/v1/candles/${good}?timeframe=1m&startTime=${startTime}&endTime=${endTime}`;
    const res = await this.fetchFn(url);
    if (!res.ok) throw new Error(`Could not load the ${good} price history (HTTP ${res.status}).`);
    const rows = (await res.json()) as { time: number; close: number; markClose?: number }[];
    return rows
      .map((r) => ({ time: r.time, close: r.markClose ?? r.close }))
      .filter((c) => Number.isFinite(c.time) && Number.isFinite(c.close))
      .sort((a, b) => a.time - b.time);
  }

  /** Market settings (leverage tiers, fees, funding interval), cached; failures are not cached. */
  private market(good: Good): Promise<MarketJson> {
    let p = this.markets.get(good);
    if (!p) {
      p = (async () => {
        const res = await this.fetchFn(`${this.apiUrl}/v1/view/exchange/market/${good}`);
        if (!res.ok) throw new Error(`Could not load the ${good} market settings (HTTP ${res.status}).`);
        return (await res.json()) as MarketJson;
      })();
      p.catch(() => this.markets.delete(good));
      this.markets.set(good, p);
    }
    return p;
  }

  async getMaxLeverage(good: Good): Promise<number> {
    const max = (await this.market(good)).leverageTiers?.[0]?.maxLeverage;
    if (typeof max !== "number" || !(max > 0)) throw new Error(`The ${good} market did not report a maximum leverage.`);
    return max;
  }

  /** Taker fee as a fraction of notional (the market JSON's takerFee, e.g. 0.00035 = 3.5 bps). */
  async getTakerFeeRate(good: Good): Promise<number | null> {
    const fee = (await this.market(good)).takerFee;
    return typeof fee === "number" && fee >= 0 ? fee : null;
  }

  /**
   * Funding per hour as a fraction of notional (positive: longs pay shorts).
   * Phoenix settles hourly; /stats/latest reports current_funding_rate in percent per hour.
   */
  async getFunding(good: Good): Promise<{ rate: number; intervalSec: number }> {
    const res = await this.fetchFn(`${this.apiUrl}/v1/market/${good}/stats/latest`);
    if (!res.ok) throw new Error(`Could not load the ${good} funding rate (HTTP ${res.status}).`);
    const j = (await res.json()) as { current_funding_rate?: number | string };
    const pct = Number(j.current_funding_rate);
    if (!Number.isFinite(pct)) throw new Error(`The ${good} market did not report a funding rate.`);
    return { rate: pct / 100, intervalSec: 3600 };
  }

  /** Average fill price for a market order of `size` units: walk the public book (asks to buy, bids to sell). */
  async estimateFill(good: Good, side: Side, size: number): Promise<number | null> {
    if (!(size > 0)) return null;
    const res = await this.fetchFn(`${this.apiUrl}/v1/view/orderbook/${good}`);
    if (!res.ok) return null;
    const book = (await res.json()) as { bids?: [number, number][]; asks?: [number, number][] };
    return walkBook(side === "long" ? book.asks : book.bids, size);
  }

  dispose() {
    for (const set of this.listeners.values()) set.clear();
    this.disconnect();
  }

  // --- internals ---

  private listenerCount() {
    let n = 0;
    for (const set of this.listeners.values()) n += set.size;
    return n;
  }

  private ensureSocket() {
    if (this.socket || this.reconnectTimer) return;
    const ws = this.createSocket(this.apiUrl.replace(/^http/, "ws") + "/v1/ws");
    this.socket = ws;
    ws.onopen = () => {
      this.reconnectDelay = RECONNECT_MIN_MS;
      ws.send(JSON.stringify({ type: "subscribe", subscription: { channel: "marketStatsV2", symbols: [...GOODS] } }));
    };
    ws.onmessage = (ev) => this.handleMessage(ev.data);
    ws.onerror = () => ws.close();
    ws.onclose = () => {
      if (this.socket !== ws) return; // closed on purpose
      this.socket = null;
      if (this.listenerCount() === 0) return;
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        this.ensureSocket();
      }, this.reconnectDelay);
      this.reconnectDelay = Math.min(this.reconnectDelay * 2, RECONNECT_MAX_MS);
    };
  }

  private disconnect() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const ws = this.socket;
    this.socket = null;
    ws?.close();
  }

  private handleMessage(data: unknown) {
    let msg: { channel?: string; stats?: { symbol?: string; markPrice?: number }[] };
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    if (msg.channel !== "marketStatsV2" || !Array.isArray(msg.stats)) return;
    const at = this.now();
    for (const s of msg.stats) {
      const good = s.symbol as Good;
      if (!this.listeners.has(good) || typeof s.markPrice !== "number" || !(s.markPrice > 0)) continue;
      const tick: PriceTick = { good, mark: s.markPrice, change60s: this.windows.get(good)!.push(at, s.markPrice), at };
      this.latestTicks.set(good, tick);
      for (const l of this.listeners.get(good)!) l(tick);
    }
  }
}

interface MarketJson {
  leverageTiers?: { maxLeverage?: number }[];
  takerFee?: number;
}

/** Size-weighted average price for `size` units from levels [price, size], best first. null if the book is too thin. */
export function walkBook(levels: [number, number][] | undefined, size: number): number | null {
  if (!levels?.length) return null;
  let left = size, cost = 0;
  for (const [price, qty] of levels) {
    const p = Number(price), q = Number(qty);
    if (!(p > 0) || !(q > 0)) continue;
    const take = Math.min(left, q);
    cost += take * p;
    left -= take;
    if (left <= 1e-12) return cost / size;
  }
  return null;
}
