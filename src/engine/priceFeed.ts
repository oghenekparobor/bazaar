// Live mark prices from the Phoenix public API (no auth, no key).
// One WebSocket for every market in use (channel marketStatsV2, ~1 msg/s; symbols can be added later), REST for the rest.

import { phoenixFetch } from "@/lib/phoenixFetch";
import { LIQUIDITY_REF_USDC, change, liquidityLevel, refSlipBps } from "./math";
import { marketInfo, type ListedMarket } from "./markets";
import { TIMEFRAME_MS, type MarketInfo, type Candle, type Good, type Liquidity, type LiquidityLevel, type Ohlc, type PriceFeed, type PriceTick, type Side, type Timeframe } from "./types";

export const DEFAULT_API_URL = "https://perp-api.phoenix.trade";
const WINDOW_MS = 60_000;
const LIQUIDITY_MS = 15_000;
const LIST_MS = 10 * 60_000;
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
  private connected = false;
  private list: { at: number; rows: Promise<ListedMarket[]> } | null = null;
  private reconnectDelay = RECONNECT_MIN_MS;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Map<Good, Set<(t: PriceTick) => void>>();
  private readonly windows = new Map<Good, PriceWindow>();
  private readonly latestTicks = new Map<Good, PriceTick>();
  private readonly markets = new Map<Good, Promise<MarketJson>>();
  private statsRead: { at: number; rows: Promise<StatsRow[]> } | null = null;

  constructor(opts: PhoenixPriceFeedOptions = {}) {
    this.apiUrl = (opts.apiUrl ?? DEFAULT_API_URL).replace(/\/$/, "");
    this.createSocket = opts.createSocket ?? ((url) => new WebSocket(url));
    this.fetchFn = opts.fetchFn ?? phoenixFetch;
    this.now = opts.now ?? Date.now;
  }

  subscribe(good: Good, listener: (t: PriceTick) => void): () => void {
    let set = this.listeners.get(good);
    if (!set) {
      this.listeners.set(good, (set = new Set()));
      if (!this.windows.has(good)) this.windows.set(good, new PriceWindow());
      if (this.connected) this.ask([good]);
    }
    set.add(listener);
    const last = this.latestTicks.get(good);
    if (last) listener(last);
    this.ensureSocket();
    return () => {
      set.delete(listener);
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
    const res = await this.get(url);
    if (!res.ok) throw new Error(`Could not load the ${good} price history (HTTP ${res.status}).`);
    const rows = (await res.json()) as { time: number; close: number; markClose?: number }[];
    return rows
      .map((r) => ({ time: r.time, close: r.markClose ?? r.close }))
      .filter((c) => Number.isFinite(c.time) && Number.isFinite(c.close))
      .sort((a, b) => a.time - b.time);
  }

  async getOhlc(good: Good, timeframe: Timeframe, count: number, urgent = false): Promise<Ohlc[]> {
    const end = this.now();
    const res = await this.get(`${this.apiUrl}/v1/candles/${good}?timeframe=${timeframe}&startTime=${end - count * TIMEFRAME_MS[timeframe]}&endTime=${end}`, urgent ? { priority: "high" } : undefined);
    if (!res.ok) throw new Error(`Could not load the ${good} price history (HTTP ${res.status}).`);
    const rows = (await res.json()) as { time: number; markOpen: number; markHigh: number; markLow: number; markClose: number }[];
    return rows
      .map((r) => ({ time: r.time, open: r.markOpen, high: r.markHigh, low: r.markLow, close: r.markClose }))
      .filter((c) => c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0)
      .sort((x, y) => x.time - y.time);
  }

  async listMarkets(): Promise<MarketInfo[]> {
    const now = this.now();
    if (!this.list || now - this.list.at > LIST_MS) {
      const rows = this.get(`${this.apiUrl}/v1/view/exchange/markets`).then(async (res) => {
        if (!res.ok) throw new Error(`Could not load the market list (HTTP ${res.status}).`);
        return (await res.json()) as ListedMarket[];
      });
      rows.catch(() => (this.list = null));
      this.list = { at: now, rows };
    }
    const [rows, stats] = await Promise.all([this.list.rows, this.stats().catch(() => [])]);
    const by = new Map(stats.map((s) => [s.symbol, s]));
    const volume = (s: string) => by.get(s)?.day_volume_usd ?? 0;
    return rows.flatMap((m) => marketInfo(m, by.get(m.symbol)) ?? []).sort((a, b) => volume(b.symbol) - volume(a.symbol));
  }

  /** Market settings (leverage tiers, fees, funding interval), cached; failures are not cached. */
  private market(good: Good): Promise<MarketJson> {
    let p = this.markets.get(good);
    if (!p) {
      p = (async () => {
        const res = await this.get(`${this.apiUrl}/v1/view/exchange/market/${good}`);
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
  async getMakerFeeRate(good: Good): Promise<number | null> {
    const fee = (await this.market(good)).makerFee;
    return typeof fee === "number" && fee >= 0 ? fee : null;
  }

  async getTakerFeeRate(good: Good): Promise<number | null> {
    const fee = (await this.market(good)).takerFee;
    return typeof fee === "number" && fee >= 0 ? fee : null;
  }

  /**
   * Funding per hour as a fraction of notional (positive: longs pay shorts).
   * Phoenix settles hourly; /markets/stats/latest reports current_funding_rate in percent per hour.
   */
  async getFunding(good: Good): Promise<{ rate: number; intervalSec: number; openInterest: number }> {
    const row = (await this.stats()).find((m) => m.symbol === good), pct = Number(row?.current_funding_rate ?? NaN);
    if (!Number.isFinite(pct)) throw new Error(`The ${good} market did not report a funding rate.`);
    return { rate: pct / 100, intervalSec: 3600, openInterest: Number(row?.open_interest) || 0 };
  }

  /** Latest stats of every market in one request, shared for 20 s. */
  private stats(): Promise<StatsRow[]> {
    const now = this.now();
    if (this.statsRead && now - this.statsRead.at < 20_000) return this.statsRead.rows;
    const rows = (async () => {
      const res = await this.get(`${this.apiUrl}/v1/markets/stats/latest`);
      if (!res.ok) throw new Error(`Could not load the funding rates (HTTP ${res.status}).`);
      return ((await res.json()) as { markets: StatsRow[] }).markets;
    })();
    rows.catch(() => (this.statsRead = null));
    this.statsRead = { at: now, rows };
    return rows;
  }

  /** Average fill price for a market order of `size` units: walk the public book (asks to buy, bids to sell). */
  async estimateFill(good: Good, side: Side, size: number): Promise<number | null> {
    if (!(size > 0)) return null;
    const book = await this.book(good);
    return book && walkBook(side === "long" ? book.asks : book.bids, size);
  }

  private get(url: string, init?: RequestInit): Promise<Response> {
    return this.fetchFn(url, init);
  }

  private async book(good: Good): Promise<Book | null> {
    const res = await this.get(`${this.apiUrl}/v1/view/orderbook/${good}`);
    return res.ok ? ((await res.json()) as Book) : null;
  }

  subscribeLiquidity(good: Good, listener: (l: Liquidity) => void): () => void {
    let current: LiquidityLevel | null = null, seen: LiquidityLevel | null = null, stopped = false;
    const read = async () => {
      let bps: number | null = null;
      try {
        const book = await this.book(good);
        const mark = this.latestTicks.get(good)?.mark ?? (Number(book?.bids?.[0]?.[0]) + Number(book?.asks?.[0]?.[0])) / 2;
        if (book && mark > 0) bps = refSlipBps(mark, walkBook(book.asks, LIQUIDITY_REF_USDC / mark), walkBook(book.bids, LIQUIDITY_REF_USDC / mark));
      } catch {
        /* unreadable: unknown */
      }
      if (stopped) return;
      const level = liquidityLevel(bps);
      // Two readings must agree before a known level changes. Unknown shows at once: never guess.
      if (current == null || current === "unknown" || level === "unknown" || level === seen) current = level;
      seen = level;
      listener({ level: current, refSlipBps: bps, at: this.now() });
    };
    void read();
    // A hidden tab reads nothing: the book is read again when the player looks.
    const timer = setInterval(() => (typeof document !== "undefined" && document.hidden) || void read(), LIQUIDITY_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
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
      this.connected = true;
      this.ask([...this.listeners.keys()]);
    };
    ws.onmessage = (ev) => this.handleMessage(ev.data);
    ws.onerror = () => ws.close();
    ws.onclose = () => {
      if (this.socket !== ws) return; // closed on purpose
      this.socket = null;
      this.connected = false;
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
    this.connected = false;
    ws?.close();
  }

  private ask(symbols: Good[]) {
    this.socket?.send(JSON.stringify({ type: "subscribe", subscription: { channel: "marketStatsV2", symbols } }));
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

interface Book {
  bids?: [number, number][];
  asks?: [number, number][];
}

interface StatsRow {
  symbol: string;
  mark_price?: number;
  prev_day_mark_price?: number;
  day_volume_usd?: number;
  current_funding_rate?: number | string;
  open_interest?: number | string;
}

interface MarketJson {
  leverageTiers?: { maxLeverage?: number }[];
  takerFee?: number;
  makerFee?: number;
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
