import { describe, expect, it } from "vitest";
import { feeFor, trapSaving, PAPER_MAKER_FEE_RATE, PAPER_TAKER_FEE_RATE, slipTier, crewLeverage, crewOf, roomFor, feeOf, fundingOf, liqFromMargin, liqPrice as liqP, netPnl as net, rentPerHour as rph, slippageBps as sbps, slippageUsdc as susd } from "./math";
import {
  STOP_PRESETS,
  liquidityLevel,
  refSlipBps,
  stopDanger,
  bellAt,
  bellHit,
  stopPastLiq,
  distanceToLiqPct,
  effectiveLeverage,
  danger,
  stopHit,
  liqPrice,
  liquidationHit,
  notional,
  pnl,
  positionSize,
  stopPrice,
  takeProfitPrice,
} from "./math";

// SPEC.md, "Worked example for the unit tests":
// Open long SOL, 100 USDC, 20x, entry 200.00.
describe("worked example: long SOL, 100 USDC, 20x, entry 200", () => {
  const entry = 200;
  const lev = 20;
  const size = positionSize(100, lev, entry);
  const liq = liqPrice("long", entry, lev);

  it("notional 2,000 and size 10 SOL", () => {
    expect(notional(100, lev)).toBe(2000);
    expect(size).toBe(10);
  });

  it("liquidation price 192.00", () => {
    expect(liq).toBeCloseTo(192, 10);
  });

  it("mark 196: pnl -40, danger 0.50 (attacking)", () => {
    expect(pnl("long", size, entry, 196)).toBeCloseTo(-40, 10);
    expect(danger("long", entry, 196, liq)).toBeCloseTo(0.5, 10);
  });

  it("mark 194: pnl -60, danger 0.75 (serious)", () => {
    expect(pnl("long", size, entry, 194)).toBeCloseTo(-60, 10);
    expect(danger("long", entry, 194, liq)).toBeCloseTo(0.75, 10);
  });

  it("mark 192: liquidated, danger 1", () => {
    expect(liquidationHit("long", 192, liq)).toBe(true);
    expect(liquidationHit("long", 192.01, liq)).toBe(false);
    expect(danger("long", entry, 192, liq)).toBe(1);
    expect(danger("long", entry, 150, liq)).toBe(1); // clamped
  });

  it("stop loss at f = 0.50: stop 195.00", () => {
    expect(stopPrice("long", entry, lev, 0.5)).toBeCloseTo(195, 10);
  });

  it("bell at g = 0.50: take profit 205.00", () => {
    expect(takeProfitPrice("long", entry, lev, 0.5)).toBeCloseTo(205, 10);
  });

  it("price moving in favour gives no danger", () => {
    expect(danger("long", entry, 210, liq)).toBe(0);
  });
});

describe("1x long: danger never appears in practice", () => {
  it("liquidation price is 1% of entry, so a 20% drop barely registers", () => {
    const liq = liqPrice("long", 200, 1);
    expect(liq).toBeCloseTo(2, 10);
    expect(danger("long", 200, 160, liq)).toBeLessThan(0.25);
  });
});

describe("short mirrors long", () => {
  const entry = 200;
  const lev = 20;
  const size = positionSize(100, lev, entry);
  const liq = liqPrice("short", entry, lev);

  it("liquidation at 208, danger 0.5 at 204, 0.75 at 206", () => {
    expect(liq).toBeCloseTo(208, 10);
    expect(danger("short", entry, 204, liq)).toBeCloseTo(0.5, 10);
    expect(danger("short", entry, 206, liq)).toBeCloseTo(0.75, 10);
    expect(liquidationHit("short", 208, liq)).toBe(true);
  });

  it("pnl is positive when price falls", () => {
    expect(pnl("short", size, entry, 190)).toBeCloseTo(100, 10);
    expect(pnl("short", size, entry, 205)).toBeCloseTo(-50, 10);
  });

  it("stop loss above entry, bell below", () => {
    expect(stopPrice("short", entry, lev, 0.5)).toBeCloseTo(205, 10);
    expect(takeProfitPrice("short", entry, lev, 0.5)).toBeCloseTo(195, 10);
  });

  it("1x short liquidates at about double the entry", () => {
    expect(liqPrice("short", 200, 1)).toBeCloseTo(398, 10);
  });
});

describe("trigger checks", () => {
  it("bell", () => {
    expect(bellHit("long", 205, 205)).toBe(true);
    expect(bellHit("long", 204.99, 205)).toBe(false);
    expect(bellHit("short", 195, 195)).toBe(true);
    expect(bellHit("short", 195.01, 195)).toBe(false);
    expect(bellHit("long", 1e9, null)).toBe(false);
  });

  it("stopLoss", () => {
    expect(stopHit("long", 195, 195)).toBe(true);
    expect(stopHit("long", 195.01, 195)).toBe(false);
    expect(stopHit("short", 205, 205)).toBe(true);
    expect(stopHit("short", 204.99, 205)).toBe(false);
    expect(stopHit("long", 0, null)).toBe(false);
  });
});

describe("Phoenix 'no liquidation price' (-1)", () => {
  it("danger is 0 and there is no distance to liquidation", () => {
    expect(danger("long", 72, 60, -1)).toBe(0);
    expect(liquidationHit("long", 60, -1)).toBe(false);
    expect(distanceToLiqPct("long", 72, -1)).toBeNull();
  });
});

describe("helpers", () => {
  it("leverage is capped at the market maximum", () => {
    expect(effectiveLeverage(20, 25)).toBe(20);
    expect(effectiveLeverage(20, 10)).toBe(10);
  });

  it("distance to liquidation in percent", () => {
    expect(distanceToLiqPct("long", 200, 192)).toBeCloseTo(4, 10);
    expect(distanceToLiqPct("short", 200, 208)).toBeCloseTo(4, 10);
    expect(distanceToLiqPct("long", 190, 192)).toBe(0);
  });
});

describe("Market Day presets", () => {
  it("bell sits a share of the entry price away", () => {
    expect(bellAt("long", 200, 0.05)).toBeCloseTo(210, 10);
    expect(bellAt("short", 200, 0.1)).toBeCloseTo(180, 10);
  });

  it("no stop-loss preset sits past liquidation at 20x", () => {
    const liq = liqPrice("long", 200, 20);
    for (const f of STOP_PRESETS) expect(stopPastLiq("long", stopPrice("long", 200, 20, f), liq)).toBe(false);
    expect(stopPastLiq("long", 191, liq)).toBe(true);
  });
});

describe("SPEC-CORRECTION-1", () => {
  it("stopDanger: where on the way to liquidation the stop sits", () => {
    expect(stopDanger("long", 200, 195, 192)).toBeCloseTo(0.625, 10);
    expect(stopDanger("long", 200, 197.5, 192)).toBeCloseTo(0.3125, 10);
    expect(stopDanger("long", 200, 195, 187)).toBeCloseTo(5 / 13, 10); // after adding 50 of margin
    expect(stopDanger("short", 200, 205, 208)).toBeCloseTo(0.625, 10);
    expect(stopDanger("long", 200, null, 192)).toBeNull();
  });

  it("liquidity levels", () => {
    expect([1.5, 2, 10, 10.1, null].map(liquidityLevel)).toEqual(["deep", "normal", "normal", "thin", "unknown"]);
    expect(refSlipBps(200, 200.03, 199.98)).toBeCloseTo(1.5, 6);
    expect(refSlipBps(200, null, 199.98)).toBeNull();
  });
});

describe("add-ons worked example (SPEC-ADDONS.md)", () => {
  it("liquidation from margin", () => {
    expect(liqFromMargin("long", 200, 10, 100)).toBeCloseTo(192, 10);
    expect(liqFromMargin("long", 200, 10, 150)).toBeCloseTo(187, 10); // added margin +50
    expect(liqFromMargin("long", 200, 10, 99)).toBeCloseTo(192.1, 10); // after a 1.00 fee
    expect(liqFromMargin("short", 200, 10, 100)).toBeCloseTo(208, 10);
    expect(liqFromMargin("long", 200, 10, 100)).toBeCloseTo(liqP("long", 200, 20), 10); // equals the main spec
    expect(liqFromMargin("long", 200, 0.5, 100)).toBe(0); // ×1 long: no liquidation line
  });
  it("fee, rent, rebate, slippage, net", () => {
    expect(feeOf(2000, 0.0005)).toBeCloseTo(1, 10);
    expect(fundingOf("long", 2000, 0.0001, 300, 3600)).toBeCloseTo(0.0167, 4);
    expect(fundingOf("short", 2000, 0.0001, 300, 3600)).toBeCloseTo(-0.0167, 4);
    expect(rph("long", 2000, 0.0001, 3600)).toBeCloseTo(0.2, 10);
    expect(sbps(true, 200, 200.06)).toBeCloseTo(3, 6);
    expect(susd(true, 200, 200.06, 10)).toBeCloseTo(0.6, 10);
    expect(susd(true, 200, 199.98, 10)).toBe(0);
    expect(slipTier(3)).toBe(1);
    expect([slipTier(0.5), slipTier(5), slipTier(20), slipTier(21)]).toEqual([0, 2, 3, 3]);
    expect(net(-40, 1, 0.0167)).toBeCloseTo(-41.0167, 10);
    expect([crewOf(1), crewOf(5), crewOf(20)]).toEqual([1, 2, 3]);
  });
});

describe("leverage by asset (SPEC-UPDATE-1.md)", () => {
  it.each([[20, [1, 5, 20]], [100, [1, 5, 20]], [25, [1, 5, 20]], [15, [1, 4, 15]], [10, [1, 3, 10]], [5, [1, 2, 5]], [3, [1, 2, 3]]])("a market with ×%i offers %j", (max, levels) => {
    expect(crewLeverage(max)).toEqual(levels);
  });

  it("draws the crew as a share of what the market allows", () => {
    expect([2, 5, 12].map((l) => crewOf(l, 20))).toEqual([1, 2, 3]);
    expect([1, 3, 8].map((l) => crewOf(l, 10))).toEqual([1, 2, 3]);
    expect([1, 2, 5].map((l) => crewOf(l, 5))).toEqual([1, 2, 3]);
  });

  it("leaves room for fees and slippage when the crew uses all a market allows", () => {
    expect(roomFor(50, 5, 25, 0.00035, 0)).toBe(250); // plenty of room: the full order
    const n = roomFor(50, 20, 20, 0.00035, 0.001);
    expect(n).toBeLessThan(1000);
    expect(n / 20 + n * 0.00135).toBeLessThan(50);
  });
});

describe("trap toll (SPEC-UPDATE-4.md Part B)", () => {
  const m = { takerFeeRate: 0.00035, makerFeeRate: 0.00005 };
  it("feeFor and trapSaving", () => {
    expect(feeFor(1000, "taker", m)).toBeCloseTo(0.35, 10);
    expect(feeFor(1000, "maker", m)).toBeCloseTo(0.05, 10);
    expect(trapSaving(1000, m)).toBeCloseTo(0.3, 10);
    expect(feeFor(1000, "taker", { takerFeeRate: 0.000035, makerFeeRate: 0.000005 })).toBeCloseTo(0.035, 10);
    expect(feeFor(0, "maker", m)).toBe(0);
  });
  it("fallback rates", () => {
    expect([PAPER_TAKER_FEE_RATE, PAPER_MAKER_FEE_RATE]).toEqual([0.00035, 0.00005]);
  });
});
