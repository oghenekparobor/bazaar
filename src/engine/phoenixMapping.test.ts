import { describe, expect, it } from "vitest";
import { closeFromFills, friendlyError, inferCloseReason, lotsToUnits, sizeInLots, ticksToUsd, toPosition, type MarketParams } from "./phoenixMapping";
import type { Position } from "./types";
import type { FillInput } from "./phoenixMapping";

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
    expect(inferCloseReason(p, 69.9)).toBe("stopLoss");
    expect(inferCloseReason(p, 70.2)).toBe("stopLoss"); // within 0.5%: the trigger ran between ticks
    expect(inferCloseReason(p, 68.9)).toBe("stopLoss"); // crossed the stop loss on the way down
    expect(inferCloseReason({ ...p, stopPrice: null }, 68.9)).toBe("liquidated");
    expect(inferCloseReason({ ...p, stopPrice: null }, 69.5)).toBe("liquidated"); // within 1% of liquidation
  });

  it("does not call a close made elsewhere a liquidation", () => {
    // Seen live: a 1x short packed up in another tab, mark nowhere near the stop loss, bell or liquidation.
    const short = { side: "short", stopPrice: 89.92, takeProfitPrice: null, liqPrice: 144.04 } as Position;
    expect(inferCloseReason(short, 71.9)).toBe("manual");
    expect(inferCloseReason({ ...p, liqPrice: -1, stopPrice: null, takeProfitPrice: null }, 50)).toBe("manual");
  });
});

describe("closeFromFills", () => {
  const f = (o: Partial<FillInput>): FillInput => ({
    marketSymbol: "SOL",
    instructionType: "PlaceMarketOrder",
    tradeType: "market",
    baseLotsBefore: "0",
    baseLotsAfter: "0",
    price: "72",
    realizedPnl: "0",
    fees: "0.001",
    ...o,
  });
  const p = { good: "SOL" as const, stopPrice: 70, takeProfitPrice: 72.12 };

  it("reads a manual close, net of both fees", () => {
    const fills = [
      f({ baseLotsBefore: "1.1", baseLotsAfter: "0", price: "72.32", realizedPnl: "-0.176", fees: "0.027844" }),
      f({ baseLotsBefore: "0", baseLotsAfter: "1.1", price: "72.48", fees: "0.027905" }),
      f({ baseLotsBefore: "1.1", baseLotsAfter: "0", realizedPnl: "5" }), // an older trade: not counted
    ];
    const r = closeFromFills(fills, p)!;
    expect(r.reason).toBe("manual");
    expect(r.realizedPnl).toBeCloseTo(-0.231749, 6);
  });

  it("reads a bell from a conditional fill, and a liquidation from the trade type", () => {
    const bell = [
      f({ instructionType: "ExecuteConditionalOrders", tradeType: "limit", baseLotsBefore: "0.05", price: "72.11", fees: "0.001262" }),
      f({ baseLotsAfter: "0.05", price: "72.11", fees: "0.001262" }),
    ];
    expect(closeFromFills(bell, p)).toMatchObject({ reason: "bell", exitPrice: 72.11 });
    expect(closeFromFills(bell, p)!.realizedPnl).toBeCloseTo(-0.002524, 6);
    const liq = [f({ tradeType: "liquidation", baseLotsBefore: "-1", realizedPnl: "-2.9" }), f({ baseLotsAfter: "-1" })];
    expect(closeFromFills(liq, p)!.reason).toBe("liquidated");
  });

  it("is null until the closing fill is in the history, and ignores other goods", () => {
    expect(closeFromFills([f({ baseLotsAfter: "1" })], p)).toBeNull();
    expect(closeFromFills([f({ marketSymbol: "ETH", baseLotsBefore: "1" })], p)).toBeNull();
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
