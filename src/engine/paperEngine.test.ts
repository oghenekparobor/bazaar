import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAPER_STORAGE_KEY, PaperEngine } from "./paperEngine";
import type { Candle, EngineState, Good, PriceFeed, PriceTick } from "./types";

class FakeFeed implements PriceFeed {
  listeners = new Map<Good, Set<(t: PriceTick) => void>>();
  maxLev: Record<Good, number> = { SOL: 25, BTC: 40, ETH: 25 };
  subscribe(good: Good, l: (t: PriceTick) => void) {
    if (!this.listeners.has(good)) this.listeners.set(good, new Set());
    this.listeners.get(good)!.add(l);
    return () => this.listeners.get(good)!.delete(l);
  }
  async getCandles(): Promise<Candle[]> {
    return [];
  }
  async getMaxLeverage(good: Good) {
    return this.maxLev[good];
  }
  tick(good: Good, mark: number) {
    for (const l of this.listeners.get(good) ?? []) l({ good, mark, change60s: 0, at: 0 });
  }
}

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

let feed: FakeFeed;
let engine: PaperEngine;

const makeEngine = (storage: MemoryStorage | null = null) => new PaperEngine(feed, { storage, now: () => 1234 });

beforeEach(() => {
  vi.useFakeTimers();
  feed = new FakeFeed();
  engine = makeEngine();
});
afterEach(() => {
  engine.dispose();
  vi.useRealTimers();
});

/** Worked example setup: long SOL, 100 USDC, 20x, entry 200. */
async function openWorkedExample() {
  feed.tick("SOL", 200);
  await engine.loadCoins(100);
  await engine.open({ good: "SOL", side: "long", collateralUsdc: 100, leverage: 20 });
}

describe("balances", () => {
  it("starts with 1,000 paper coins at home and none at market", () => {
    const s = engine.getState();
    expect(s.mode).toBe("paper");
    expect(s.walletUsdc).toBe(1000);
    expect(s.marketUsdc).toBe(0);
    expect(s.position).toBeNull();
  });

  it("load and take home move coins instantly", async () => {
    await engine.loadCoins(250);
    expect(engine.getState()).toMatchObject({ walletUsdc: 750, marketUsdc: 250 });
    await engine.takeCoinsHome(50);
    expect(engine.getState()).toMatchObject({ walletUsdc: 800, marketUsdc: 200 });
  });

  it("rejects loading more than is at home, with a plain message in state.error", async () => {
    await expect(engine.loadCoins(2000)).rejects.toThrow("You only have 1,000 coins at home.");
    expect(engine.getState().error).toBe("You only have 1,000 coins at home.");
    await engine.loadCoins(10);
    expect(engine.getState().error).toBeNull(); // cleared by the next good action
  });

  it("becomes ready on the first price", () => {
    expect(engine.getState().ready).toBe(false);
    feed.tick("BTC", 60000);
    expect(engine.getState().ready).toBe(true);
  });
});

describe("open: worked example", () => {
  it("fills at mark with the spec's numbers", async () => {
    await openWorkedExample();
    const s = engine.getState();
    expect(s.marketUsdc).toBe(0);
    expect(s.position).toMatchObject({
      good: "SOL",
      side: "long",
      collateralUsdc: 100,
      leverage: 20,
      size: 10,
      entryPrice: 200,
      markPrice: 200,
      unrealizedPnl: 0,
      stopPrice: null,
      takeProfitPrice: null,
      openedAt: 1234,
    });
    expect(s.position!.liqPrice).toBeCloseTo(192, 10);
  });

  it("tracks pnl as the mark moves: -40 at 196, -60 at 194", async () => {
    await openWorkedExample();
    feed.tick("SOL", 196);
    expect(engine.getState().position!.unrealizedPnl).toBeCloseTo(-40, 10);
    feed.tick("SOL", 194);
    expect(engine.getState().position!.unrealizedPnl).toBeCloseTo(-60, 10);
  });

  it("ignores ticks for other goods", async () => {
    await openWorkedExample();
    feed.tick("BTC", 1);
    expect(engine.getState().position!.markPrice).toBe(200);
  });
});

describe("open: rejections", () => {
  it("needs a price", async () => {
    await engine.loadCoins(100);
    await expect(engine.open({ good: "ETH", side: "long", collateralUsdc: 100, leverage: 5 })).rejects.toThrow(
      "No ETH price yet",
    );
  });

  it("rejects collateral above coins at market", async () => {
    feed.tick("SOL", 200);
    await engine.loadCoins(50);
    await expect(engine.open({ good: "SOL", side: "long", collateralUsdc: 100, leverage: 5 })).rejects.toThrow(
      "Only 50 coins are free at the market",
    );
  });

  it("rejects leverage above the market maximum", async () => {
    feed.maxLev.SOL = 10;
    feed.tick("SOL", 200);
    await engine.loadCoins(100);
    await expect(engine.open({ good: "SOL", side: "long", collateralUsdc: 100, leverage: 20 })).rejects.toThrow(
      "The SOL market allows at most 10x",
    );
  });

  it("rejects a second position", async () => {
    await openWorkedExample();
    await engine.loadCoins(100);
    await expect(engine.open({ good: "SOL", side: "short", collateralUsdc: 50, leverage: 1 })).rejects.toThrow(
      "already at the market",
    );
  });
});

describe("endings", () => {
  it("liquidated at 192: collateral lost", async () => {
    await openWorkedExample();
    feed.tick("SOL", 192);
    const s = engine.getState();
    expect(s.position).toBeNull();
    expect(s.marketUsdc).toBe(0);
    expect(s.lastClose).toEqual({ reason: "liquidated", realizedPnl: -100, at: 1234 });
  });

  it("firebreak at 195 closes at the trigger price, keeping 50", async () => {
    await openWorkedExample();
    await engine.setFirebreak(195);
    feed.tick("SOL", 196);
    expect(engine.getState().position).not.toBeNull();
    feed.tick("SOL", 194.5); // gaps past the line: still fills at 195
    const s = engine.getState();
    expect(s.position).toBeNull();
    expect(s.lastClose).toMatchObject({ reason: "firebreak", realizedPnl: -50 });
    expect(s.marketUsdc).toBe(50);
  });

  it("bell at 205 closes at the trigger price, paying 150", async () => {
    await openWorkedExample();
    await engine.setBell(205);
    feed.tick("SOL", 206);
    const s = engine.getState();
    expect(s.lastClose).toMatchObject({ reason: "bell", realizedPnl: 50 });
    expect(s.marketUsdc).toBe(150);
  });

  it("checks bell, then firebreak, then liquidation", async () => {
    await openWorkedExample();
    await engine.setFirebreak(195);
    feed.tick("SOL", 150); // past both the firebreak and liquidation in one tick
    expect(engine.getState().lastClose!.reason).toBe("firebreak");
  });

  it("manual close (pack up) at mark", async () => {
    await openWorkedExample();
    feed.tick("SOL", 201);
    await engine.close();
    const s = engine.getState();
    expect(s.lastClose).toMatchObject({ reason: "manual", realizedPnl: 10 });
    expect(s.marketUsdc).toBe(110);
  });

  it("short: liquidated at 208", async () => {
    feed.tick("SOL", 200);
    await engine.loadCoins(100);
    await engine.open({ good: "SOL", side: "short", collateralUsdc: 100, leverage: 20 });
    feed.tick("SOL", 207.9);
    expect(engine.getState().position).not.toBeNull();
    feed.tick("SOL", 208);
    expect(engine.getState().lastClose!.reason).toBe("liquidated");
  });
});

describe("firebreak and bell validation", () => {
  it("long: firebreak must be below the price, bell above", async () => {
    await openWorkedExample();
    await expect(engine.setFirebreak(201)).rejects.toThrow("must be below the current price");
    await expect(engine.setBell(199)).rejects.toThrow("must be above the current price");
  });

  it("can be removed with null", async () => {
    await openWorkedExample();
    await engine.setFirebreak(195);
    await engine.setFirebreak(null);
    expect(engine.getState().position!.stopPrice).toBeNull();
  });

  it("needs an open position", async () => {
    await expect(engine.setBell(1)).rejects.toThrow("Your trader is at home");
    await expect(engine.close()).rejects.toThrow("Your trader is at home");
  });
});

describe("heartbeat", () => {
  it("emits at least once per second while a position is open, and stops after", async () => {
    const seen: EngineState[] = [];
    engine.subscribe((s) => seen.push(s));
    await openWorkedExample();
    const before = seen.length;
    vi.advanceTimersByTime(3000);
    expect(seen.length - before).toBe(3);
    await engine.close();
    const after = seen.length;
    vi.advanceTimersByTime(3000);
    expect(seen.length).toBe(after);
  });
});

describe("persistence and reset", () => {
  it("saves balances and the open position, and restores them", async () => {
    const storage = new MemoryStorage();
    engine.dispose();
    engine = makeEngine(storage);
    await openWorkedExample();
    await engine.setFirebreak(195);
    feed.tick("SOL", 198);
    const saved = JSON.parse(storage.getItem(PAPER_STORAGE_KEY)!);
    expect(saved.position.stopPrice).toBe(195);
    expect(saved.position.markPrice).toBe(200); // ticks are not saved

    const reloaded = makeEngine(storage);
    expect(reloaded.getState()).toMatchObject({ walletUsdc: 900, marketUsdc: 0 });
    expect(reloaded.getState().position).toMatchObject({ entryPrice: 200, size: 10, stopPrice: 195 });
    reloaded.dispose();
  });

  it("adopts a change another tab saved, keeping the live mark", async () => {
    const storage = new MemoryStorage();
    engine.dispose();
    engine = makeEngine(storage);
    const other = makeEngine(storage); // a second tab on the same save
    await openWorkedExample();
    other.reloadFromStorage();
    feed.tick("SOL", 198);
    await engine.setBell(210);
    other.reloadFromStorage();
    expect(other.getState().position).toMatchObject({ takeProfitPrice: 210, markPrice: 198, unrealizedPnl: -20 });
    expect(other.getState().marketUsdc).toBe(engine.getState().marketUsdc);
    other.dispose();
  });

  it("survives corrupt or blocked storage", () => {
    const corrupt = new MemoryStorage();
    corrupt.setItem(PAPER_STORAGE_KEY, "{not json");
    const e1 = makeEngine(corrupt);
    expect(e1.getState().walletUsdc).toBe(1000);
    e1.dispose();

    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {},
    };
    const e2 = new PaperEngine(feed, { storage: blocked });
    expect(() => e2.loadCoins(10)).not.toThrow();
    e2.dispose();
  });

  it("reset restores 1,000 coins and clears the position", async () => {
    await openWorkedExample();
    engine.reset();
    expect(engine.getState()).toMatchObject({ walletUsdc: 1000, marketUsdc: 0, position: null, lastClose: null });
  });
});
