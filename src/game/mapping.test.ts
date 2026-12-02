import { describe, expect, it } from "vitest";
import { chestStep, chestTone, crowdMood, crowdSize, deriveStallView, fireStage } from "./mapping";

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
  it("happy when the move helps the stall", () => {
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

describe("fire stages", () => {
  it("smoke at 0.5, flames at 0.75, burning at 1", () => {
    expect(fireStage(0)).toBe("none");
    expect(fireStage(0.49)).toBe("none");
    expect(fireStage(0.5)).toBe("smoke");
    expect(fireStage(0.74)).toBe("smoke");
    expect(fireStage(0.75)).toBe("flames");
    expect(fireStage(0.99)).toBe("flames");
    expect(fireStage(1)).toBe("burning");
  });
});

describe("coin chest", () => {
  it("five steps: empty at total loss, middle at even, full at double", () => {
    expect(chestStep(100, -100)).toBe(0);
    expect(chestStep(100, -50)).toBe(1);
    expect(chestStep(100, 0)).toBe(2);
    expect(chestStep(100, 50)).toBe(3);
    expect(chestStep(100, 100)).toBe(4);
    expect(chestStep(100, 500)).toBe(4);
    expect(chestStep(0, 0)).toBe(0);
  });

  it("tone follows the sign of pnl", () => {
    expect(chestTone(1)).toBe("profit");
    expect(chestTone(-1)).toBe("loss");
    expect(chestTone(0)).toBe("even");
  });
});

describe("deriveStallView", () => {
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
  };

  it("is null with no position", () => {
    expect(deriveStallView(null, 0)).toBeNull();
  });

  it("worked example at mark 196: smoke, chest one step below even, angry crowd on a falling price", () => {
    expect(deriveStallView(position, -0.0025)).toEqual({
      good: "SOL",
      side: "long",
      crowd: { count: 3, mood: "angry" },
      chest: { step: 1, tone: "loss", pnl: -40 },
      fire: { value: 0.5, stage: "smoke" },
      guards: { firebreak: null, bell: false },
    });
  });

  it("places a firebreak at 195 five eighths of the way to the stall (liq 192), and shows a hung bell", () => {
    const v = deriveStallView({ ...position, stopPrice: 195, takeProfitPrice: 205 }, 0);
    expect(v?.guards.firebreak).toBeCloseTo(0.625);
    expect(v?.guards.bell).toBe(true);
  });
});
