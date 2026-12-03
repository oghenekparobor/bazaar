import { describe, expect, it } from "vitest";
import { cashStep, cashTone, crewForLeverage, crowdMood, crowdSize, deriveFarmView, floodStage } from "./mapping";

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

describe("flood stages", () => {
  it("clouds at 0.5, rain at 0.75, washed away at 1", () => {
    expect(floodStage(0)).toBe("none");
    expect(floodStage(0.49)).toBe("none");
    expect(floodStage(0.5)).toBe("clouds");
    expect(floodStage(0.74)).toBe("clouds");
    expect(floodStage(0.75)).toBe("rain");
    expect(floodStage(0.99)).toBe("rain");
    expect(floodStage(1)).toBe("washed");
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
    expect([1, 2, 5, 10].map(crewForLeverage)).toEqual([1, 1, 2, 2]);
  });
  it("follows the leverage actually used when a market caps it", () => {
    expect(crewForLeverage(3)).toBe(1);
    expect(crewForLeverage(20)).toBe(3);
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
    sandbagsUsdc: 0,
    feesPaid: 0,
    fundingPaid: 0,
    netPnl: -40,
    slippageUsdc: 0,
  };

  it("is null with no position", () => {
    expect(deriveFarmView(null, 0)).toBeNull();
  });

  it("worked example at mark 196: clouds, cash stack one step below even, angry crowd on a falling price", () => {
    expect(deriveFarmView(position, -0.0025)).toEqual({
      good: "SOL",
      side: "long",
      crew: 3,
      leverage: 20,
      crowd: { count: 3, mood: "angry" },
      cash: { step: 1, tone: "loss", pnl: -40 },
      flood: { value: 0.5, stage: "clouds", risk: expect.closeTo(1 - 4 / 196 / 0.3, 10) },
      guards: { gutter: null, bell: false },
    });
  });

  it("places a gutter at 195 five eighths of the way to the farm (liq 192), and shows a hung bell", () => {
    const v = deriveFarmView({ ...position, stopPrice: 195, takeProfitPrice: 205 }, 0);
    expect(v?.guards.gutter).toBeCloseTo(0.625);
    expect(v?.guards.bell).toBe(true);
  });
});
