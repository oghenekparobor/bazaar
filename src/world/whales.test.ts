import { describe, expect, it } from "vitest";
import type { WhaleSighting } from "./types";
import { groupFills, pickVisible, whaleThreshold, whaleTier, WHALE_FLOOR_USDC, type Fill } from "./whales";

const fill = (more: Partial<Fill>): Fill => ({ signature: "s", baseQty: 1, price: 1, at: 0, liquidation: false, ...more });
const sighting = (more: Partial<WhaleSighting>): WhaleSighting => ({
  id: "x", symbol: "SOL", notionalUsdc: 30_000, avgPrice: 1, side: null, tier: 1, thresholdUsdc: 25_000, authority: null, at: 0, readAt: 0, ...more,
});
/** n sizes whose 99th percentile (nearest rank) is p. */
const sizesWithP99 = (n: number, p: number) => Array.from({ length: n }, (_, i) => (i < Math.ceil(0.99 * n) - 1 ? p / 10 : i === Math.ceil(0.99 * n) - 1 ? p : p * 2));

describe("whales", () => {
  it("groupFills adds up fills that share a signature", () => {
    const g = groupFills([fill({ baseQty: 100, price: 200 }), fill({ baseQty: 50, price: 201 }), fill({ baseQty: 50, price: 202 })]);
    expect(g).toHaveLength(1);
    expect(g[0].notionalUsdc).toBe(40_150);
    expect(g[0].avgPrice).toBeCloseTo(200.75, 10);
    expect(g[0].side).toBe("buy");
  });

  it("groupFills leaves out liquidations", () => {
    expect(groupFills([fill({ signature: "a", liquidation: true }), fill({ signature: "b", baseQty: -2, price: 10 })]).map((g) => [g.signature, g.side])).toEqual([["b", "sell"]]);
  });

  it("whaleThreshold uses the floor until 200 orders are seen", () => {
    expect(whaleThreshold(Array(150).fill(1e9))).toBe(WHALE_FLOOR_USDC);
  });

  it("whaleThreshold is the 99th percentile, never under the floor", () => {
    expect(whaleThreshold(sizesWithP99(1000, 180_000))).toBe(180_000);
    expect(whaleThreshold(sizesWithP99(1000, 9_000))).toBe(25_000);
  });

  it("whaleTier", () => {
    expect(whaleTier(24_999, 25_000)).toBeNull();
    expect([whaleTier(25_000, 25_000), whaleTier(74_999, 25_000)]).toEqual([1, 1]);
    expect([whaleTier(75_000, 25_000), whaleTier(249_999, 25_000)]).toEqual([2, 2]);
    expect(whaleTier(250_000, 25_000)).toBe(3);
  });

  it("pickVisible keeps the 3 newest across markets", () => {
    const list = ["SOL", "BTC", "ETH", "NVDA", "SPY"].map((symbol, i) => sighting({ id: symbol, symbol, at: i * 1000 }));
    expect(pickVisible(list, 10_000).map((w) => w.id)).toEqual(["SPY", "NVDA", "ETH"]);
  });

  it("pickVisible shows one whale per market in 30 seconds: the larger", () => {
    const list = [sighting({ id: "a", at: 0, notionalUsdc: 30_000 }), sighting({ id: "b", at: 10_000, notionalUsdc: 90_000 })];
    expect(pickVisible(list, 20_000).map((w) => w.id)).toEqual(["b"]);
  });

  it("pickVisible never shows a whale older than 10 minutes", () => {
    expect(pickVisible([sighting({ at: 0 })], 11 * 60_000)).toEqual([]);
  });
});
