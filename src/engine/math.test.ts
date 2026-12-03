import { describe, expect, it } from "vitest";
import { beeCount, crewOf, feeOf, fundingOf, liqFromMargin, liqPrice as liqP, netPnl as net, rentPerHour as rph, slippageBps as sbps, slippageUsdc as susd } from "./math";
import {
  bellAt,
  bellHit,
  floodRisk,
  gutterAt,
  gutterPastFlood,
  distanceToFloodPct,
  effectiveLeverage,
  flood,
  gutterHit,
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

  it("mark 196: pnl -40, flood 0.50 (clouds gather)", () => {
    expect(pnl("long", size, entry, 196)).toBeCloseTo(-40, 10);
    expect(flood("long", entry, 196, liq)).toBeCloseTo(0.5, 10);
  });

  it("mark 194: pnl -60, flood 0.75 (rain and rising water)", () => {
    expect(pnl("long", size, entry, 194)).toBeCloseTo(-60, 10);
    expect(flood("long", entry, 194, liq)).toBeCloseTo(0.75, 10);
  });

  it("mark 192: liquidated, flood 1", () => {
    expect(liquidationHit("long", 192, liq)).toBe(true);
    expect(liquidationHit("long", 192.01, liq)).toBe(false);
    expect(flood("long", entry, 192, liq)).toBe(1);
    expect(flood("long", entry, 150, liq)).toBe(1); // clamped
  });

  it("gutter at f = 0.50: stop 195.00", () => {
    expect(stopPrice("long", entry, lev, 0.5)).toBeCloseTo(195, 10);
  });

  it("bell at g = 0.50: take profit 205.00", () => {
    expect(takeProfitPrice("long", entry, lev, 0.5)).toBeCloseTo(205, 10);
  });

  it("price moving in favour gives no flood", () => {
    expect(flood("long", entry, 210, liq)).toBe(0);
  });
});

describe("1x long: the flood never appears in practice", () => {
  it("liquidation price is 1% of entry, so a 20% drop barely registers", () => {
    const liq = liqPrice("long", 200, 1);
    expect(liq).toBeCloseTo(2, 10);
    expect(flood("long", 200, 160, liq)).toBeLessThan(0.25);
  });
});

describe("short mirrors long", () => {
  const entry = 200;
  const lev = 20;
  const size = positionSize(100, lev, entry);
  const liq = liqPrice("short", entry, lev);

  it("liquidation at 208, flood 0.5 at 204, 0.75 at 206", () => {
    expect(liq).toBeCloseTo(208, 10);
    expect(flood("short", entry, 204, liq)).toBeCloseTo(0.5, 10);
    expect(flood("short", entry, 206, liq)).toBeCloseTo(0.75, 10);
    expect(liquidationHit("short", 208, liq)).toBe(true);
  });

  it("pnl is positive when price falls", () => {
    expect(pnl("short", size, entry, 190)).toBeCloseTo(100, 10);
    expect(pnl("short", size, entry, 205)).toBeCloseTo(-50, 10);
  });

  it("gutter above entry, bell below", () => {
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

  it("gutter", () => {
    expect(gutterHit("long", 195, 195)).toBe(true);
    expect(gutterHit("long", 195.01, 195)).toBe(false);
    expect(gutterHit("short", 205, 205)).toBe(true);
    expect(gutterHit("short", 204.99, 205)).toBe(false);
    expect(gutterHit("long", 0, null)).toBe(false);
  });
});

describe("Phoenix 'no liquidation price' (-1)", () => {
  it("flood is 0 and there is no distance to flood", () => {
    expect(flood("long", 72, 60, -1)).toBe(0);
    expect(liquidationHit("long", 60, -1)).toBe(false);
    expect(distanceToFloodPct("long", 72, -1)).toBeNull();
  });
});

describe("helpers", () => {
  it("leverage is capped at the market maximum", () => {
    expect(effectiveLeverage(20, 25)).toBe(20);
    expect(effectiveLeverage(20, 10)).toBe(10);
  });

  it("distance to flood in percent", () => {
    expect(distanceToFloodPct("long", 200, 192)).toBeCloseTo(4, 10);
    expect(distanceToFloodPct("short", 200, 208)).toBeCloseTo(4, 10);
    expect(distanceToFloodPct("long", 190, 192)).toBe(0);
  });
});

describe("Market Day presets", () => {
  it("gutter and bell sit a share of the entry price away", () => {
    expect(gutterAt("long", 200, 0.05)).toBeCloseTo(190, 10);
    expect(bellAt("long", 200, 0.05)).toBeCloseTo(210, 10);
    expect(gutterAt("short", 200, 0.02)).toBeCloseTo(204, 10);
    expect(bellAt("short", 200, 0.1)).toBeCloseTo(180, 10);
  });

  it("flood risk rises over the last 30% before liquidation", () => {
    expect(floodRisk("long", 200, 100)).toBe(0); // 50% away
    expect(floodRisk("long", 200, 170)).toBeCloseTo(0.5, 10); // 15% away
    expect(floodRisk("short", 200, 200)).toBe(1);
    expect(floodRisk("long", 200, -1)).toBe(0);
  });

  it("a 10% gutter at 10x sits past the flood", () => {
    const liq = liqPrice("long", 200, 10); // 182
    expect(gutterPastFlood("long", gutterAt("long", 200, 0.1), liq)).toBe(true);
    expect(gutterPastFlood("long", gutterAt("long", 200, 0.05), liq)).toBe(false);
  });
});


describe("add-ons worked example (SPEC-ADDONS.md)", () => {
  it("liquidation from margin", () => {
    expect(liqFromMargin("long", 200, 10, 100)).toBeCloseTo(192, 10);
    expect(liqFromMargin("long", 200, 10, 150)).toBeCloseTo(187, 10); // sandbags +50
    expect(liqFromMargin("long", 200, 10, 99)).toBeCloseTo(192.1, 10); // after a 1.00 toll
    expect(liqFromMargin("short", 200, 10, 100)).toBeCloseTo(208, 10);
    expect(liqFromMargin("long", 200, 10, 100)).toBeCloseTo(liqP("long", 200, 20), 10); // equals the main spec
    expect(liqFromMargin("long", 200, 0.5, 100)).toBe(0); // ×1 long: no flood line
  });
  it("toll, rent, rebate, bees, net", () => {
    expect(feeOf(2000, 0.0005)).toBeCloseTo(1, 10);
    expect(fundingOf("long", 2000, 0.0001, 300, 3600)).toBeCloseTo(0.0167, 4);
    expect(fundingOf("short", 2000, 0.0001, 300, 3600)).toBeCloseTo(-0.0167, 4);
    expect(rph("long", 2000, 0.0001, 3600)).toBeCloseTo(0.2, 10);
    expect(sbps(true, 200, 200.06)).toBeCloseTo(3, 6);
    expect(susd(true, 200, 200.06, 10)).toBeCloseTo(0.6, 10);
    expect(susd(true, 200, 199.98, 10)).toBe(0);
    expect(beeCount(3)).toBe(1);
    expect([beeCount(0.5), beeCount(5), beeCount(20), beeCount(21)]).toEqual([0, 2, 3, 3]);
    expect(net(-40, 1, 0.0167)).toBeCloseTo(-41.0167, 10);
    expect([crewOf(1), crewOf(5), crewOf(20)]).toEqual([1, 2, 3]);
  });
});
