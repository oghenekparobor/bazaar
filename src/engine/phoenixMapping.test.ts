import { describe, expect, it } from "vitest";
import { friendlyError, inferCloseReason, lotsToUnits, sizeInLots, ticksToUsd, toPosition, type MarketParams } from "./phoenixMapping";
import type { Position } from "./types";

const SOL: MarketParams = { symbol: "SOL", tickSize: 100, baseLotsDecimals: 2, marketPubkey: "x" };

describe("units", () => {
  it("converts ticks and lots with the values seen on mainnet", () => {
    expect(ticksToUsd("7447", SOL)).toBeCloseTo(74.47);
    expect(ticksToUsd(7014, SOL)).toBeCloseTo(70.14);
    expect(lotsToUnits("5", SOL)).toBeCloseTo(0.05);
  });

  it("sizes an open in whole lots and returns 0 below the minimum", () => {
    expect(sizeInLots(5, 1, 72.3, SOL)).toBe(6); // 0.0691 SOL -> 6 lots
    expect(sizeInLots(100, 20, 72, SOL)).toBe(2777);
    expect(sizeInLots(0.5, 1, 72, SOL)).toBe(0);
  });
});

describe("toPosition", () => {
  const row = {
    symbol: "SOL",
    basePositionLots: "5",
    entryPriceTicks: "7231",
    conditionalTakeProfitTriggers: [{ trigger: { triggerPriceTicks: "7447" }, status: "active" }],
    conditionalStopLossTriggers: [{ trigger: { triggerPriceTicks: "7014" }, status: "active" }],
  };

  it("reads side, size, entry, triggers and the saved load", () => {
    const p = toPosition(row, SOL, {
      mark: 72.5,
      liqUi: "-1",
      accountCollateral: 5,
      record: { good: "SOL", side: "long", collateralUsdc: 3.62, leverage: 1, openedAt: 10 },
      now: 99,
    })!;
    expect(p).toMatchObject({ good: "SOL", side: "long", size: 0.05, collateralUsdc: 3.62, leverage: 1, liqPrice: -1, openedAt: 10 });
    expect(p.entryPrice).toBeCloseTo(72.31);
    expect(p.unrealizedPnl).toBeCloseTo(0.0095);
    expect(p.stopPrice).toBeCloseTo(70.14);
    expect(p.takeProfitPrice).toBeCloseTo(74.47);
  });

  it("is null for a zero row, reads shorts, and falls back to account collateral without a record", () => {
    expect(toPosition({ ...row, basePositionLots: "0" }, SOL, { mark: 72, liqUi: "-1", accountCollateral: 5, record: null, now: 0 })).toBeNull();
    const p = toPosition({ ...row, basePositionLots: "-500", conditionalStopLossTriggers: [], conditionalTakeProfitTriggers: [] }, SOL, {
      mark: 72,
      liqUi: "75.10",
      accountCollateral: 18,
      record: null,
      now: 0,
    })!;
    expect(p).toMatchObject({ side: "short", size: 5, collateralUsdc: 18, leverage: 20, liqPrice: 75.1, stopPrice: null });
  });
});

describe("inferCloseReason", () => {
  const p = { side: "long", stopPrice: 70, takeProfitPrice: 75, liqPrice: 69 } as Position;
  it("names the ending from the last mark", () => {
    expect(inferCloseReason(p, 75.2)).toBe("bell");
    expect(inferCloseReason(p, 69.9)).toBe("gutter");
    expect(inferCloseReason(p, 70.2)).toBe("gutter"); // within 0.5%: the trigger fired between ticks
    expect(inferCloseReason(p, 68.9)).toBe("gutter"); // crossed the gutter on the way down
    expect(inferCloseReason({ ...p, stopPrice: null }, 68.9)).toBe("liquidated");
  });
});

describe("friendlyError", () => {
  it("gives one plain message per failure", () => {
    expect(friendlyError(new Error("User rejected the request."))).toMatch(/cancelled in your wallet/);
    expect(friendlyError(new Error("Transaction simulation failed: insufficient funds for fee"))).toMatch(/SOL for network fees/);
    expect(friendlyError(new Error("Not confirmed after 60 s: abc"))).toMatch(/did not answer in time/);
    expect(friendlyError(new Error("custom program error: 0x5004"))).toMatch(/more than you can take home/);
    expect(friendlyError(new Error("something odd"))).toMatch(/^Phoenix did not accept that: something odd/);
  });
});
