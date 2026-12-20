import { describe, expect, it } from "vitest";
import { SNOWMEN, snowOn, snowingOn, standing } from "./season";
import { TREES, okAt } from "./world";

describe("winter", () => {
  it("snows from 1 December to 5 January", () => {
    for (const d of [new Date(2026, 10, 30, 23, 59), new Date(2027, 0, 6), new Date(2027, 6, 1)]) expect(snowingOn(d)).toBe(false);
    for (const d of [new Date(2026, 11, 1), new Date(2026, 11, 31, 23, 59), new Date(2027, 0, 1), new Date(2027, 0, 5, 23, 59)]) {
      expect(snowingOn(d)).toBe(true);
      expect(snowOn(d)).toBe(1);
    }
    expect(snowOn(new Date(2026, 10, 30, 23, 59))).toBe(0);
  });
  it("then melts a little every day and is gone by 15 January", () => {
    const days = Array.from({ length: 11 }, (_, i) => snowOn(new Date(2027, 0, i + 5)));
    days.slice(1).forEach((s, i) => expect(s).toBeLessThan(days[i]));
    expect(days[9]).toBeGreaterThan(0);
    expect(days[10]).toBe(0);
    expect(snowOn(new Date(2027, 0, 31))).toBe(0);
    expect(snowOn(new Date(2027, 6, 1))).toBe(0);
  });
  it("stands the snowmen on open ground, and takes them all away with the snow", () => {
    for (const [x, y] of SNOWMEN) {
      expect(okAt(x, y)).toBe(true);
      for (const [tx, ty] of TREES) expect(Math.hypot(tx - x, ty - y)).toBeGreaterThan(60);
    }
    expect(standing(1)).toHaveLength(SNOWMEN.length);
    expect(standing(1 / 10)).toHaveLength(1);
    expect(standing(0)).toHaveLength(0);
  });
});
