import { describe, expect, it } from "vitest";
import { VolatilityTracker, baselineOf, burstAt, crowdOf, range5m, reachOf, volatilityLevel } from "./volatility";

describe("volatility (worked examples)", () => {
  it("high 201.00, low 199.80, mark 200.40, typical 0.0025 is 2.40 times normal", () => {
    const r = range5m(201, 199.8, 200.4);
    expect(r).toBeCloseTo(0.00599, 5);
    expect(r / 0.0025).toBeCloseTo(2.4, 2);
    expect(volatilityLevel(r / 0.0025)).toBe("high");
    expect(reachOf(r, 200, 192)).toBeCloseTo(0.15, 2); // 20x long: 4% away
    expect([0.6, 0.75, 1.5, 3].map(volatilityLevel)).toEqual(["low", "normal", "high", "extreme"]);
    expect(reachOf(r, 200, null)).toBeNull();
  });

  it("burst threshold: 0.5% floor, or four times a normal minute", () => {
    expect(burstAt(0.0008)).toBe(0.005);
    expect(burstAt(0.002)).toBe(0.008);
  });

  it("crowd: +24% long packed, -8% short busy, +3% quiet", () => {
    const year = 365 * 86_400, at = (a: number) => crowdOf((a * 3600) / year, 3600);
    expect(at(0.24)).toMatchObject({ side: "long", level: "packed" });
    expect(at(-0.08)).toMatchObject({ side: "short", level: "busy" });
    expect(at(0.03)).toMatchObject({ side: null, level: "quiet" });
  });

  it("baseline from one-minute candles", () => {
    const cs = Array.from({ length: 100 }, (_, i) => ({ time: i * 60_000, high: 101, low: 100, close: i % 2 ? 100 : 100.1 }));
    expect(baselineOf(cs)!.typical5m).toBeCloseTo(0.01, 3);
    expect(baselineOf(cs)!.typical60).toBeCloseTo(0.001, 4);
    expect(baselineOf(cs.slice(0, 10))).toBeNull();
  });

  it("a burst lasts at least 5 seconds and cannot restart for a minute", () => {
    const t = new VolatilityTracker({ typical5m: 0.0025, typical60: 0.0008 });
    t.push(0, 100);
    expect(t.push(60_000, 100.4).burst).toBeNull();
    expect(t.push(61_000, 100.9).burst).toMatchObject({ direction: "up" });
    expect(t.push(63_000, 100.1).burst).not.toBeNull();
    expect(t.push(67_000, 100.1).burst).toBeNull();
    expect(t.push(90_000, 102).burst).toBeNull(); // too soon
    expect(t.push(128_000, 102).burst).toMatchObject({ direction: "up" });
  });

  it("a burst hovering at the limit stays on while the move grows", () => {
    const t = new VolatilityTracker({ typical5m: 0.0025, typical60: 0.0008 });
    for (let s = 0; s <= 60; s++) t.push(s * 1000, 100);
    expect(t.push(61_000, 99.49).burst).toMatchObject({ direction: "down" });
    expect(t.push(68_000, 99.55).burst).not.toBeNull(); // 0.45%: just under
    expect(t.push(75_000, 99.2).burst!.movePct).toBeCloseTo(0.008, 4);
  });
});
