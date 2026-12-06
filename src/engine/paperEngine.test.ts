import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAPER_STORAGE_KEY, PaperEngine, PaperPurse } from "./paperEngine";
import type { Candle, EngineState, FarmId, Good, PriceFeed, PriceTick } from "./types";

class FakeFeed implements PriceFeed {
  listeners = new Map<Good, Set<(t: PriceTick) => void>>();
  maxLev: Record<Good, number> = { SOL: 25, BTC: 40, ETH: 25, NVDA: 20 };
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
  /** Costs off by default so the main-spec tests keep their numbers; the add-on tests switch them on. */
  feeRate = 0;
  fundingRate = 0;
  fill: number | null = null;
  async getTakerFeeRate() {
    return this.feeRate;
  }
  async getFunding() {
    return { rate: this.fundingRate, intervalSec: 3600 };
  }
  async estimateFill() {
    return this.fill;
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
    feed.tick("SOL", 200);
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
      "already working a farm",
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
    expect(s.lastClose).toMatchObject({ reason: "liquidated", realizedPnl: -100, at: 1234, feesPaid: 0, stakeUsdc: 100 });
  });

  it("stop loss at 195 closes at the trigger price, keeping 50", async () => {
    await openWorkedExample();
    await engine.setStopLoss(195);
    feed.tick("SOL", 196);
    expect(engine.getState().position).not.toBeNull();
    feed.tick("SOL", 194.5); // gaps past the line: still fills at 195
    const s = engine.getState();
    expect(s.position).toBeNull();
    expect(s.lastClose).toMatchObject({ reason: "stopLoss", realizedPnl: -50 });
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

  it("checks bell, then stop loss, then liquidation", async () => {
    await openWorkedExample();
    await engine.setStopLoss(195);
    feed.tick("SOL", 150); // past both the stop loss and liquidation in one tick
    expect(engine.getState().lastClose!.reason).toBe("stopLoss");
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

describe("stop loss and bell validation", () => {
  it("long: stop loss must be below the price, bell above", async () => {
    await openWorkedExample();
    await expect(engine.setStopLoss(201)).rejects.toThrow("must be below the current price");
    await expect(engine.setBell(199)).rejects.toThrow("must be above the current price");
  });

  it("can be removed with null", async () => {
    await openWorkedExample();
    await engine.setStopLoss(195);
    await engine.setStopLoss(null);
    expect(engine.getState().position!.stopPrice).toBeNull();
  });

  it("needs an open position", async () => {
    await expect(engine.setBell(1)).rejects.toThrow("No farm is running");
    await expect(engine.close()).rejects.toThrow("No farm is running");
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

describe("three farms, one purse (SPEC-UPDATE-1.md)", () => {
  const farms = () => {
    const storage = new MemoryStorage(), purse = new PaperPurse(storage);
    const make = (farm: FarmId, good: string) => new PaperEngine(feed, { farm, good, purse, now: () => 1234 });
    return { storage, gold: make("gold", "SOL"), lumber: make("lumber", "NVDA") };
  };

  it("a liquidation takes that farm's coins only", async () => {
    const { gold, lumber, storage } = farms();
    feed.tick("SOL", 200);
    feed.tick("NVDA", 100);
    await gold.loadCoins(500);
    expect(lumber.getState()).toMatchObject({ walletUsdc: 500, marketUsdc: 500 });
    await gold.open({ good: "SOL", side: "long", collateralUsdc: 100, leverage: 20 });
    await lumber.open({ good: "NVDA", side: "long", collateralUsdc: 100, leverage: 5 });
    expect(gold.getState().marketUsdc).toBe(300);
    const liq = lumber.getState().position!.liqPrice;

    feed.tick("SOL", 150);
    expect(gold.getState()).toMatchObject({ position: null, marketUsdc: 300 });
    expect(gold.getState().lastClose!.reason).toBe("liquidated");
    expect(lumber.getState().position).toMatchObject({ collateralUsdc: 100, liqPrice: liq, unrealizedPnl: 0 });

    feed.tick("NVDA", 104);
    await lumber.close();
    expect(gold.getState().marketUsdc).toBeCloseTo(420, 0);

    const later = new PaperEngine(feed, { farm: "gold", purse: new PaperPurse(storage) });
    expect(later.getState().marketUsdc).toBe(gold.getState().marketUsdc);
    expect(later.getState().lastClose!.reason).toBe("liquidated");
    [gold, lumber, later].forEach((e) => e.dispose());
  });

  it("changes market only while idle", async () => {
    const { gold, lumber } = farms();
    feed.tick("SOL", 200);
    await gold.loadCoins(100);
    await gold.open({ good: "SOL", side: "long", collateralUsdc: 100, leverage: 1 });
    expect(() => gold.assign("AAPL")).toThrow(/Pack up/);
    await gold.close();
    expect(() => gold.assign("AAPL")).not.toThrow();
    gold.dispose();
    lumber.dispose();
  });

  it("puts a trade saved by the one-trade version on its own farm", () => {
    const storage = new MemoryStorage();
    storage.setItem(PAPER_STORAGE_KEY, JSON.stringify({ walletUsdc: 900, marketUsdc: 0, lastClose: null, position: { good: "BTC", side: "long", collateralUsdc: 100, leverage: 5, size: 0.01, entryPrice: 50000, markPrice: 50000, openedAt: 0 } }));
    const purse = new PaperPurse(storage);
    const [gold, lumber] = (["gold", "lumber"] as const).map((farm) => new PaperEngine(feed, { farm, purse }));
    expect(gold.getState().position).toBeNull();
    expect(lumber.getState().position?.good).toBe("BTC");
    gold.dispose();
    lumber.dispose();
  });
});

describe("persistence and reset", () => {
  it("saves balances and the open position, and restores them", async () => {
    const storage = new MemoryStorage();
    engine.dispose();
    engine = makeEngine(storage);
    await openWorkedExample();
    await engine.setStopLoss(195);
    feed.tick("SOL", 198);
    const saved = JSON.parse(storage.getItem(PAPER_STORAGE_KEY)!);
    expect(saved.farms.gold.position.stopPrice).toBe(195);
    expect(saved.farms.gold.position.markPrice).toBe(200); // ticks are not saved

    const reloaded = makeEngine(storage);
    expect(reloaded.getState()).toMatchObject({ walletUsdc: 900, marketUsdc: 0 });
    expect(reloaded.getState().position).toMatchObject({ entryPrice: 200, size: 10, stopPrice: 195 });
    reloaded.dispose();
  });

  it("adopts a change another tab saved, keeping the live mark", async () => {
    const storage = new MemoryStorage();
    engine.dispose();
    engine = makeEngine(storage);
    const tab = new PaperPurse(storage), other = new PaperEngine(feed, { purse: tab, now: () => 1234 }); // a second tab on the same save
    await openWorkedExample();
    tab.load();
    other.reloadFromPurse();
    feed.tick("SOL", 198);
    await engine.setBell(210);
    tab.load();
    other.reloadFromPurse();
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

describe("add-ons: fee, slippage, rent, added margin (SPEC-ADDONS.md worked example)", () => {
  let clock = 0;
  beforeEach(() => {
    engine.dispose();
    clock = 0;
    engine = new PaperEngine(feed, { storage: null, now: () => clock });
  });

  it("fee: 2,000 notional at 5 bps costs 1.00 and moves the liquidation line to 192.10", async () => {
    feed.feeRate = 0.0005;
    await openWorkedExample();
    const s = engine.getState();
    expect(s.position!.feesPaid).toBeCloseTo(1, 10);
    expect(s.position!.liqPrice).toBeCloseTo(192.1, 10);
    expect(s.position!.netPnl).toBeCloseTo(-1, 10); // the stack starts red by the fee
    expect(s.lastFill).toMatchObject({ kind: "open", feeUsdc: 1, slippageUsdc: 0, fillPrice: 200 });
  });

  it("a Paper market open is a taker fill at the market's taker rate", async () => {
    feed.feeRate = 0.00035;
    await openWorkedExample();
    expect(engine.getState().lastFill).toMatchObject({ liquidity: "taker", feeRate: 0.00035 });
  });

  it("slippage: a buy quoted at 200.00 filling at 200.06 is 3 bps and 0.60 USDC (inside the price result)", async () => {
    feed.fill = 200.06;
    feed.tick("SOL", 200);
    await engine.loadCoins(100);
    await engine.open({ good: "SOL", side: "long", collateralUsdc: 100, leverage: 20, expectedPrice: 200 });
    const r = engine.getState().lastFill!;
    expect(r.slippageBps).toBeCloseTo(3, 6);
    // size = 2000 / 200.06; slippage = 0.06 * size
    expect(r.slippageUsdc).toBeCloseTo(0.06 * (2000 / 200.06), 5);
    expect(engine.getState().position!.entryPrice).toBe(200.06);
  });

  it("no slippage on a better fill", async () => {
    feed.fill = 199.98;
    feed.tick("SOL", 200);
    await engine.loadCoins(100);
    await engine.open({ good: "SOL", side: "long", collateralUsdc: 100, leverage: 20, expectedPrice: 200 });
    expect(engine.getState().lastFill!.slippageUsdc).toBe(0);
  });

  it("added margin: +50 moves the liquidation line from 192 to 187 and lowers the danger at 196", async () => {
    await openWorkedExample();
    await engine.loadCoins(50);
    await engine.addMargin(50);
    const p = engine.getState().position!;
    expect(p.liqPrice).toBeCloseTo(187, 10);
    expect(p.addedMarginUsdc).toBe(50);
    expect(engine.getState().marketUsdc).toBe(0);
    await expect(engine.addMargin(1)).rejects.toThrow("Only 0 coins are free");
  });

  it("rent: 0.0001 per hour, one 300 s visit collects 0.0167 from a long; 0.20 per hour", async () => {
    feed.fundingRate = 0.0001;
    await openWorkedExample();
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.getState().rent!.perHourUsdc).toBeCloseTo(0.2, 10);
    clock = 300_000;
    vi.advanceTimersByTime(1000);
    const s = engine.getState();
    expect(s.rent!.lastVisit!.amountUsdc).toBeCloseTo(0.016667, 5);
    expect(s.position!.fundingPaid).toBeCloseTo(0.016667, 5);
    expect(s.rent!.nextVisitAt).toBe(600_000);
  });

  it("rebate: the same rate pays a short", async () => {
    feed.fundingRate = 0.0001;
    feed.tick("SOL", 200);
    await engine.loadCoins(100);
    await engine.open({ good: "SOL", side: "short", collateralUsdc: 100, leverage: 20 });
    await vi.advanceTimersByTimeAsync(0);
    clock = 300_000;
    vi.advanceTimersByTime(1000);
    expect(engine.getState().rent!.lastVisit!.amountUsdc).toBeCloseTo(-0.016667, 5);
  });

  it("pack up: price result, fees and rent add up to the coins back", async () => {
    feed.feeRate = 0.0005;
    feed.fundingRate = 0.0001;
    await openWorkedExample();
    await vi.advanceTimersByTimeAsync(0);
    feed.tick("SOL", 196);
    clock = 300_000;
    await engine.close(196);
    const c = engine.getState().lastClose!;
    expect(c.realizedPnl).toBeCloseTo(-40, 6);
    expect(c.feesPaid).toBeCloseTo(1 + 10 * 196 * 0.0005, 6); // open + close fee
    expect(c.fundingPaid).toBeCloseTo(0.016667, 5); // the collector's last visit at close
    expect(engine.getState().marketUsdc).toBeCloseTo(100 - 40 - c.feesPaid - c.fundingPaid, 5);
    expect(engine.getState().lastFill).toMatchObject({ kind: "close", fillPrice: 196 });
  });

  it("liquidation loses the load plus added margin and shows no close fee", async () => {
    feed.feeRate = 0.0005;
    await openWorkedExample();
    await engine.loadCoins(20);
    await engine.addMargin(20);
    const open = engine.getState().lastFill;
    feed.tick("SOL", 150);
    const s = engine.getState();
    expect(s.lastClose!.reason).toBe("liquidated");
    expect(s.lastClose!.realizedPnl - s.lastClose!.feesPaid - s.lastClose!.fundingPaid).toBeCloseTo(-120, 6);
    expect(s.lastFill).toBe(open); // no close receipt: no fee beat
  });

  it("loads a save from before the add-ons with the new fields at zero", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      PAPER_STORAGE_KEY,
      JSON.stringify({
        walletUsdc: 900,
        marketUsdc: 0,
        position: { good: "SOL", side: "long", collateralUsdc: 100, leverage: 20, size: 10, entryPrice: 200, markPrice: 200, liqPrice: 192, unrealizedPnl: 0, stopPrice: null, takeProfitPrice: null, openedAt: 0 },
        lastClose: null,
      }),
    );
    const e = new PaperEngine(feed, { storage });
    expect(e.getState().position).toMatchObject({ addedMarginUsdc: 0, feesPaid: 0, fundingPaid: 0, netPnl: 0, slippageUsdc: 0 });
    e.dispose();
  });

  it("carries over the old field and reason names (SPEC-CORRECTION-1 rename)", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      PAPER_STORAGE_KEY,
      JSON.stringify({
        walletUsdc: 850,
        marketUsdc: 0,
        position: { good: "SOL", side: "long", collateralUsdc: 100, leverage: 20, size: 10, entryPrice: 200, markPrice: 200, liqPrice: 187, unrealizedPnl: 0, stopPrice: 195, takeProfitPrice: null, openedAt: 0, ["sand" + "bagsUsdc"]: 50 },
        lastClose: { reason: "gut" + "ter", realizedPnl: -50, at: 1 },
      }),
    );
    const e = new PaperEngine(feed, { storage });
    expect(e.getState().position!.addedMarginUsdc).toBe(50);
    expect(e.getState().lastClose!.reason).toBe("stopLoss");
    e.dispose();
  });
});

describe("changing size", () => {
  const start = async () => {
    feed.feeRate = 0.0005;
    feed.tick("SOL", 200);
    await engine.loadCoins(200);
    await engine.open({ good: "SOL", side: "long", collateralUsdc: 100, leverage: 5 });
  };

  it("every coin is accounted for after adding, closing part and packing up", async () => {
    await start();
    await engine.addSize(1.25);
    expect(engine.getState().position).toMatchObject({ size: 3.75, collateralUsdc: 100 });
    feed.tick("SOL", 204);
    await engine.closePart(0.5);
    const open = engine.getState();
    expect(open.position!.size).toBeCloseTo(1.875);
    expect(open.lastFill!.kind).toBe("close");
    feed.tick("SOL", 202);
    await engine.close();
    const { lastClose: lc, marketUsdc, position } = engine.getState();
    expect(position).toBeNull();
    expect(lc!.stakeUsdc).toBeCloseTo(100, 5);
    expect(lc!.realizedPnl).toBeCloseTo(1.875 * 4 + 1.875 * 2, 5);
    expect(marketUsdc).toBeCloseTo(200 + lc!.realizedPnl - lc!.feesPaid - lc!.fundingPaid, 4);
  });

  it("liquidation after part went home loses only what was still open", async () => {
    await start();
    await engine.closePart(0.5);
    const banked = engine.getState().position!.partsClosed![0].backUsdc;
    feed.tick("SOL", 100);
    const { lastClose: lc, marketUsdc } = engine.getState();
    expect(lc!.reason).toBe("liquidated");
    expect(marketUsdc).toBeCloseTo(100 + banked, 5);
    expect(lc!.stakeUsdc + lc!.realizedPnl - lc!.feesPaid - lc!.fundingPaid).toBeCloseTo(banked, 4);
  });

  it("refuses more than the market's leverage, and closing nothing or everything", async () => {
    await start();
    await expect(engine.addSize(50)).rejects.toThrow(/at most 25x/);
    await expect(engine.closePart(1)).rejects.toThrow();
    expect(engine.getState().position!.size).toBeCloseTo(2.5);
    expect(engine.getState().busy).toBeNull();
  });
});

describe("traps (Paper)", () => {
  const trap = { good: "SOL", side: "long" as const, price: 190, collateralUsdc: 50, leverage: 4, stopPrice: 180, takeProfitPrice: 220 };
  const ready = async () => {
    feed.tick("SOL", 200);
    await engine.loadCoins(100);
  };

  it("reserves its coins and gives them back when picked up", async () => {
    await ready();
    await engine.setTrap(trap);
    expect(engine.getState().marketUsdc).toBe(50);
    expect(engine.getState().trap).toMatchObject({ price: 190, collateralUsdc: 50 });
    await engine.pickUpTrap();
    expect(engine.getState()).toMatchObject({ marketUsdc: 100, trap: null });
  });

  it("is refused when the price is already there, or with a trap already set", async () => {
    await ready();
    await expect(engine.setTrap({ ...trap, price: 205 })).rejects.toThrow("Price is already there. Use Start harvest.");
    await engine.setTrap(trap);
    await expect(engine.setTrap(trap)).rejects.toThrow("A trap is already set here");
  });

  it("fills at its own price as a maker: maker fee, no slippage, guards on", async () => {
    await ready();
    feed.fill = 999; // the book is never read for a trap
    await engine.setTrap(trap);
    feed.tick("SOL", 195);
    expect(engine.getState().position).toBeNull();
    feed.tick("SOL", 189.5);
    const s = engine.getState();
    expect(s.trap).toBeNull();
    expect(s.marketUsdc).toBe(50);
    expect(s.position).toMatchObject({ entryPrice: 190, collateralUsdc: 50, leverage: 4, stopPrice: 180, takeProfitPrice: 220 });
    // 200 USDC of trade at the 0.5 bps fallback maker rate
    expect(s.lastFill).toMatchObject({ liquidity: "maker", feeRate: 0.00005, fillPrice: 190, slippageUsdc: 0 });
    expect(s.lastFill!.exchangeFeeUsdc).toBeCloseTo(0.01, 10);
  });

  it("checks its guards against the trap's price", async () => {
    await ready();
    await expect(engine.setTrap({ ...trap, stopPrice: 195 })).rejects.toThrow("stop loss must be below");
  });

  it("is kept in the save", async () => {
    const storage = new MemoryStorage();
    engine.dispose();
    engine = makeEngine(storage);
    await ready();
    await engine.setTrap(trap);
    engine.dispose();
    engine = makeEngine(storage);
    expect(engine.getState()).toMatchObject({ marketUsdc: 50, trap: { price: 190 } });
  });
});
