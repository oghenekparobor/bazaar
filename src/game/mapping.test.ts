import { describe, expect, it } from "vitest";
import { cashStep, cashTone, crewForLeverage, crowdMood, crowdSize, deriveFarmView, dangerStage, attackerOf, defenderOf } from "./mapping";

describe("crowd size: -0.5%..+0.5% onto 0..12 buyers", () => {
  it("maps the ends and the middle", () => {
    expect(crowdSize(-0.005)).toBe(0);
    expect(crowdSize(0)).toBe(6);
    expect(crowdSize(0.005)).toBe(12);
  });

  it("clamps outside the range", () => {
    expect(crowdSize(-0.05)).toBe(0);
    expect(crowdSize(0.05)).toBe(12);
  });

  it("is linear in between", () => {
    expect(crowdSize(0.0025)).toBe(9);
    expect(crowdSize(-0.0025)).toBe(3);
  });
});

describe("crowd mood", () => {
  it("happy when the move helps the farm", () => {
    expect(crowdMood("long", 0.001)).toBe("happy");
    expect(crowdMood("short", -0.001)).toBe("happy");
  });

  it("angry (IOUs) when it hurts", () => {
    expect(crowdMood("long", -0.001)).toBe("angry");
    expect(crowdMood("short", 0.001)).toBe("angry");
  });

  it("calm with no move", () => {
    expect(crowdMood("long", 0)).toBe("calm");
  });
});

describe("danger stages", () => {
  it("quiet, prowling from 0.25, attacking from 0.5, ablaze from 0.75, destroyed at 1", () => {
    expect([0, 0.2499, 0.25, 0.4999, 0.5, 0.75, 0.99, 1].map(dangerStage)).toEqual(["quiet", "quiet", "prowling", "prowling", "attacking", "ablaze", "ablaze", "destroyed"]);
  });
  it("bears attack a long and bulls guard it; a short swaps them", () => {
    expect([attackerOf("long"), defenderOf("long")]).toEqual(["bear", "bull"]);
    expect([attackerOf("short"), defenderOf("short")]).toEqual(["bull", "bear"]);
  });
});

describe("cash stack", () => {
  it("five steps: empty at total loss, middle at even, full at double", () => {
    expect(cashStep(100, -100)).toBe(0);
    expect(cashStep(100, -50)).toBe(1);
    expect(cashStep(100, 0)).toBe(2);
    expect(cashStep(100, 50)).toBe(3);
    expect(cashStep(100, 100)).toBe(4);
    expect(cashStep(100, 500)).toBe(4);
    expect(cashStep(0, 0)).toBe(0);
  });

  it("tone follows the sign of pnl", () => {
    expect(cashTone(1)).toBe("profit");
    expect(cashTone(-1)).toBe("loss");
    expect(cashTone(0)).toBe("even");
  });
});

describe("crew size", () => {
  it("is 1 farmhand below 5x, 2 from 5x and 3 at 20x", () => {
    expect([1, 2, 5, 10].map((x) => crewForLeverage(x))).toEqual([1, 1, 2, 2]);
  });
  it("follows the leverage actually used when a market caps it", () => {
    expect(crewForLeverage(3, 10)).toBe(2);
    expect(crewForLeverage(10, 10)).toBe(3);
  });
});

describe("deriveFarmView", () => {
  const position = {
    good: "SOL" as const,
    side: "long" as const,
    collateralUsdc: 100,
    leverage: 20,
    size: 10,
    entryPrice: 200,
    markPrice: 196,
    liqPrice: 192,
    unrealizedPnl: -40,
    stopPrice: null,
    takeProfitPrice: null,
    openedAt: 0,
    addedMarginUsdc: 0,
    feesPaid: 0,
    fundingPaid: 0,
    netPnl: -40,
    slippageUsdc: 0,
  };

  it("is null with no position", () => {
    expect(deriveFarmView(null, 0)).toBeNull();
  });

  it("worked example at mark 196: bears attacking, cash stack one step below even, angry crowd on a falling price", () => {
    expect(deriveFarmView(position, -0.0025)).toEqual({
      good: "SOL",
      side: "long",
      crew: 3,
      leverage: 20,
      crowd: { count: 3, mood: "angry" },
      cash: { step: 1, tone: "loss", pnl: -40 },
      danger: { value: 0.5, stage: "attacking", attacker: "bear", attackers: 3, defender: "bull", stop: null },
    });
  });

  it("stands the bulls at 0.625 for a stop at 195 (liquidation 192)", () => {
    expect(deriveFarmView({ ...position, stopPrice: 195 }, 0)?.danger.stop).toBeCloseTo(0.625);
  });

  it("short: entry 200, liquidation 208, mark 204 is three bulls attacking", () => {
    const v = deriveFarmView({ ...position, side: "short", liqPrice: 208, markPrice: 204 }, 0)!;
    expect(v.danger).toMatchObject({ value: 0.5, stage: "attacking", attacker: "bull", attackers: 3 });
  });
});
