import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhoenixPriceFeed, PriceWindow } from "./priceFeed";
import type { PriceTick } from "./types";

describe("PriceWindow", () => {
  it("first sample has no change", () => {
    expect(new PriceWindow().push(0, 100)).toBe(0);
  });

  it("compares with the mark about 60 s ago", () => {
    const w = new PriceWindow();
    w.push(0, 100);
    w.push(30_000, 101);
    expect(w.push(59_000, 102)).toBeCloseTo(0.02, 10); // baseline still t=0
    expect(w.push(61_000, 103)).toBeCloseTo(0.03, 10); // baseline t=0 still the newest ≥60 s old
    expect(w.push(91_000, 103)).toBeCloseTo(103 / 101 - 1, 10); // baseline moved to t=30 s
  });
});

class FakeSocket {
  static instances: FakeSocket[] = [];
  sent: string[] = [];
  closed = false;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  constructor(public url: string) {
    FakeSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
    this.onclose?.({} as CloseEvent);
  }
  open() {
    this.onopen?.({} as Event);
  }
  emit(stats: { symbol: string; markPrice: number }[]) {
    this.onmessage?.({ data: JSON.stringify({ channel: "marketStatsV2", stats }) } as MessageEvent);
  }
  drop() {
    this.onclose?.({} as CloseEvent);
  }
}

describe("PhoenixPriceFeed", () => {
  let now = 0;
  const make = (fetchFn?: typeof fetch) =>
    new PhoenixPriceFeed({
      apiUrl: "https://api.test",
      createSocket: (url) => new FakeSocket(url),
      fetchFn,
      now: () => now,
    });

  beforeEach(() => {
    FakeSocket.instances = [];
    now = 1_000_000;
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("opens one socket, asks for the markets in use, and adds new ones later", () => {
    const feed = make();
    feed.subscribe("SOL", () => {});
    feed.subscribe("BTC", () => {});
    expect(FakeSocket.instances).toHaveLength(1);
    const ws = FakeSocket.instances[0];
    expect(ws.url).toBe("wss://api.test/v1/ws");
    ws.open();
    expect(JSON.parse(ws.sent[0])).toEqual({
      type: "subscribe",
      subscription: { channel: "marketStatsV2", symbols: ["SOL", "BTC"] },
    });
    feed.subscribe("NVDA", () => {});
    expect(JSON.parse(ws.sent[1]).subscription.symbols).toEqual(["NVDA"]);
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it("routes ticks to the right listeners with change60s", () => {
    const feed = make();
    const sol: PriceTick[] = [];
    const eth: PriceTick[] = [];
    feed.subscribe("SOL", (t) => sol.push(t));
    feed.subscribe("ETH", (t) => eth.push(t));
    const ws = FakeSocket.instances[0];
    ws.open();
    ws.emit([{ symbol: "SOL", markPrice: 100 }, { symbol: "BTC", markPrice: 60000 }]);
    now += 60_000;
    ws.emit([{ symbol: "SOL", markPrice: 101 }, { symbol: "ETH", markPrice: 1600 }]);
    expect(sol.map((t) => t.mark)).toEqual([100, 101]);
    expect(sol[1].change60s).toBeCloseTo(0.01, 10);
    expect(eth).toHaveLength(1);
    expect(eth[0].change60s).toBe(0);
    expect(feed.latest("BTC")).toBeNull(); // nobody asked for it
  });

  it("ignores junk messages", () => {
    const feed = make();
    const ticks: PriceTick[] = [];
    feed.subscribe("SOL", (t) => ticks.push(t));
    const ws = FakeSocket.instances[0];
    ws.onmessage?.({ data: "not json" } as MessageEvent);
    ws.onmessage?.({ data: JSON.stringify({ channel: "subscriptionStatus" }) } as MessageEvent);
    ws.emit([{ symbol: "SOL", markPrice: 0 }]);
    expect(ticks).toHaveLength(0);
  });

  it("replays the latest tick to a new subscriber", () => {
    const feed = make();
    feed.subscribe("SOL", () => {});
    FakeSocket.instances[0].emit([{ symbol: "SOL", markPrice: 72 }]);
    const late: PriceTick[] = [];
    feed.subscribe("SOL", (t) => late.push(t));
    expect(late.map((t) => t.mark)).toEqual([72]);
  });

  it("reconnects with backoff after a drop", () => {
    const feed = make();
    feed.subscribe("SOL", () => {});
    FakeSocket.instances[0].drop();
    expect(FakeSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1_000);
    expect(FakeSocket.instances).toHaveLength(2);
    FakeSocket.instances[1].drop();
    vi.advanceTimersByTime(1_000);
    expect(FakeSocket.instances).toHaveLength(2); // backoff doubled to 2 s
    vi.advanceTimersByTime(1_000);
    expect(FakeSocket.instances).toHaveLength(3);
  });

  it("closes the socket when the last listener leaves, and does not reconnect", () => {
    const feed = make();
    const off = feed.subscribe("SOL", () => {});
    off();
    expect(FakeSocket.instances[0].closed).toBe(true);
    vi.advanceTimersByTime(30_000);
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it("loads candles as mark closes, oldest first", async () => {
    const fetchFn = vi.fn(async () =>
      new Response(
        JSON.stringify([
          { time: 2, close: 9, markClose: 10.5 },
          { time: 1, close: 9, markClose: 10 },
        ]),
      ),
    ) as unknown as typeof fetch;
    const candles = await make(fetchFn).getCandles("SOL", 60);
    expect(candles).toEqual([
      { time: 1, close: 10 },
      { time: 2, close: 10.5 },
    ]);
    expect(String((fetchFn as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0])).toBe(
      `https://api.test/v1/candles/SOL?timeframe=1m&startTime=${now - 3_600_000}&endTime=${now}`,
    );
  });

  it("reads and caches max leverage from the first leverage tier", async () => {
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify({ leverageTiers: [{ maxLeverage: 25 }, { maxLeverage: 1 }] })),
    ) as unknown as typeof fetch;
    const feed = make(fetchFn);
    expect(await feed.getMaxLeverage("SOL")).toBe(25);
    expect(await feed.getMaxLeverage("SOL")).toBe(25);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("gives a plain error when the market call fails, and retries next time", async () => {
    let ok = false;
    const fetchFn = vi.fn(async () =>
      ok ? new Response(JSON.stringify({ leverageTiers: [{ maxLeverage: 40 }] })) : new Response("", { status: 503 }),
    ) as unknown as typeof fetch;
    const feed = make(fetchFn);
    await expect(feed.getMaxLeverage("BTC")).rejects.toThrow("Could not load the BTC market settings (HTTP 503).");
    ok = true;
    expect(await feed.getMaxLeverage("BTC")).toBe(40);
  });

  it("liquidity: two readings must agree before the level changes; an empty book is unknown at once", async () => {
    let spread = 0.03;
    let empty = false;
    const fetchFn = (async () => ({
      ok: true,
      json: async () => (empty ? { bids: [], asks: [] } : { asks: [[200 + spread, 1000]], bids: [[199.98, 1000]] }),
    })) as unknown as typeof fetch;
    const feed = new PhoenixPriceFeed({ apiUrl: "https://api.test", createSocket: (u) => new FakeSocket(u) as never, fetchFn, now: () => now });
    feed.subscribe("SOL", () => {});
    FakeSocket.instances[0].emit([{ symbol: "SOL", markPrice: 200 }]);
    const levels: string[] = [];
    const off = feed.subscribeLiquidity("SOL", (l) => levels.push(l.level));
    await vi.advanceTimersByTimeAsync(0);
    spread = 0.5; // 25 bps
    await vi.advanceTimersByTimeAsync(15_000);
    await vi.advanceTimersByTimeAsync(15_000);
    empty = true;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(levels).toEqual(["deep", "deep", "thin", "unknown"]);
    off();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(levels).toHaveLength(4);
  });
});
