import { describe, expect, it } from "vitest";
import { recordOf } from "./client";
import { accountDanger } from "./danger";
import { buildBoats, type MarketInfo } from "./boats";
import { pageOf, symbolsOf } from "./pages";

const market = (symbol: string, assetId: number): MarketInfo => ({ symbol, assetId, baseLotsDecimals: 2, leverageTiers: [{ maxLeverage: 25, maxSizeBaseLots: 1e9 }], riskFactors: { maintenanceBps: 5000, upnlBps: 10_000 } });
const markets = [market("SOL", 0), market("HYPE", 9)];
const acct = (lots: number, quoteUsd: number, collateralUsd: number, assetId = 0) => ({ key: "K" + lots + assetId, authority: "A", collateralUsd, activeAt: null, positions: [{ assetId, lots, quoteUsd }] });

const SOL_ONLY = new Map([["SOL", "crypto" as const]]);

describe("world boats", () => {
  it("long 10 SOL from 200 with 100 margin, mark 196", () => {
    const [p] = buildBoats([acct(1000, -2000, 100)], markets, { SOL: 196 }, SOL_ONLY, 1);
    expect(p).toMatchObject({ symbol: "SOL", assetClass: "crypto", side: "long", size: 10, entryPrice: 200, notionalUsdc: 1960, pnlUsdc: -40, hasStop: null });
    // 19.6x on a 25x market: three workers.
    expect(p.workers).toBe(3);
    expect(p.pnlPct).toBeCloseTo(-0.02);
    // 100 + 10(P - 200) = 10P * 2%
    expect(p.liqPrice).toBeCloseTo(1900 / 9.8, 1);
    expect(p.danger).toBeCloseTo(4 / (200 - 1900 / 9.8), 2);
  });

  it("skips unwatched markets and dust, but counts their margin", () => {
    expect(buildBoats([acct(1000, -2000, 100, 9), acct(1, -1.9, 5)], markets, { SOL: 196, HYPE: 196 }, SOL_ONLY, 1)).toEqual([]);
  });

  it("draws any watched market", () => {
    const all = new Map([["SOL", "crypto" as const], ["HYPE", "crypto" as const]]);
    expect(buildBoats([acct(1000, -2000, 100, 9)], markets, { HYPE: 196 }, all, 1).map((b) => b.symbol)).toEqual(["HYPE"]);
  });

  it("uses the health ratio when the liquidation price is on the winning side of entry", () => {
    expect(accountDanger("long", 200, 210, 205, 0.8)).toBe(0.8);
    expect(accountDanger("long", 200, 196, 192, 0.1)).toBe(0.5);
    expect(accountDanger("long", 200, 196, null, 0.9)).toBe(0);
  });

  it("pages 24 at a time, filtered and sorted", () => {
    const all = buildBoats(Array.from({ length: 30 }, (_, i) => acct((i + 1) * 100 * (i % 2 ? 1 : -1), (i % 2 ? -1 : 1) * (i + 1) * 200, 500)), markets, { SOL: 200 }, SOL_ONLY, 1);
    const first = pageOf(all, { sort: "biggest" }, 1);
    expect([first.boats.length, first.total, first.nextOffset, first.boats[0].size]).toEqual([24, 30, 24, 30]);
    expect(pageOf(all, { sort: "biggest", offset: 24 }, 1)).toMatchObject({ nextOffset: null });
    expect(pageOf(all, { sort: "biggest", side: "long" }, 1).total).toBe(15);
  });

  it("hides trades open under 5 minutes, and filters by class and ticker", () => {
    const [b] = buildBoats([acct(1000, -2000, 100)], markets, { SOL: 196 }, SOL_ONLY, 10 * 60_000);
    const young = { ...b, id: "y", openedAt: 10 * 60_000 - 60_000 }, old = { ...b, id: "o", openedAt: 0 };
    expect(pageOf([young, old, b], { sort: "newest" }, 1).boats.map((x) => x.id)).toEqual([b.id, "o"]);
    expect(pageOf([b], { sort: "biggest", assetClass: "equity" }, 1).total).toBe(0);
    expect(pageOf([b], { sort: "biggest", symbol: "BTC" }, 1).total).toBe(0);
    expect(symbolsOf([young, b])).toEqual(["SOL"]);
  });

  it("sums the last 30 days and counts liquidations", () => {
    const day = 86_400_000, t = (ago: number, pnlUsdc: number, liquidated = false) => ({ symbol: "SOL", side: "long" as const, pnlUsdc, pnlPct: 0, liquidated, closedAt: 100 * day - ago * day });
    expect(recordOf([t(1, 5), t(2, -8, true), t(40, 100)], 100 * day)).toMatchObject({ pnl30dUsdc: -3, liquidations: 1, pnl30dComplete: true });
  });
});
