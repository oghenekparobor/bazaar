import { describe, expect, it } from "vitest";
import { grown, shrunk, sumParts } from "./resize";
import type { Position } from "./types";

const p = (o: Partial<Position>): Position => ({
  good: "SOL", side: "long", collateralUsdc: 100, leverage: 5, size: 2.5, entryPrice: 200, markPrice: 204, liqPrice: 162, unrealizedPnl: 10, stopPrice: null, takeProfitPrice: null,
  openedAt: 0, addedMarginUsdc: 0, feesPaid: 0, fundingPaid: 0, netPnl: 10, slippageUsdc: 0, ...o,
});

describe("changing size (worked examples)", () => {
  it("extra crew: 2.5 at 200 plus 1.25 at 204", () => {
    const n = grown(p({}), 1.25, 204, 0);
    expect(n.size).toBe(3.75);
    expect(n.entryPrice).toBeCloseTo(201.3333, 4);
    expect(n.liqPrice).toBeCloseTo(176.68, 2);
    expect(n.leverage).toBe(7.55);
  });

  it("part home: 50% of 10 at 204, fee 0.51", () => {
    const { position, part } = shrunk(p({ size: 10, leverage: 20 }), 0.5, 204, 0.51, 1);
    expect(part).toMatchObject({ realizedPnl: 20, feesPaid: 0.51, backUsdc: 69.49 });
    expect(position).toMatchObject({ size: 5, collateralUsdc: 50, entryPrice: 200 });
    expect(sumParts(position.partsClosed).back).toBe(69.49);
  });
});
