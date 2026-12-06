import { describe, expect, it } from "vitest";
import { laneY, reslot, sailingY, wobble } from "./layout";

describe("sea layout", () => {
  it("lanes run from the coast (bottom) out to the trench (top)", () => {
    const ys = ([1, 2, 3, 4] as const).map((l) => laneY(l));
    expect(ys).toEqual([...ys].sort((a, b) => b - a));
  });

  it("a boat sails to a new lane over 2 seconds", () => {
    expect(sailingY(1, 2, 0, 0)).toBe(laneY(1));
    expect(sailingY(1, 2, 0, 2000)).toBe(laneY(2));
    const mid = sailingY(1, 2, 0, 1000);
    expect(mid).toBeLessThan(laneY(1));
    expect(mid).toBeGreaterThan(laneY(2));
  });

  it("the shallows use two rows, alternating along the coast", () => {
    expect(laneY(1, 0)).not.toBe(laneY(1, 1));
    expect(laneY(1, 0)).toBe(laneY(1, 2));
    expect(laneY(3, 0)).toBe(laneY(3, 1));
  });

  it("wobble is stable and bounded", () => {
    expect(wobble("abc")).toBe(wobble("abc"));
    for (const id of ["a", "b", "xyz", "7xKp...3fQa"]) expect(Math.abs(wobble(id))).toBeLessThanOrEqual(1);
  });

  it("boats in view keep their place; the rest follow the fresh order", () => {
    // Slots 1 and 2 are on screen. Fresh order swapped everything.
    expect(reslot(["a", "b", "c", "d"], ["d", "c", "b", "a"], new Set([1, 2]))).toEqual(["d", "b", "c", "a"]);
  });

  it("a boat gone from the feed leaves its watched slot as it is; new boats fill slots off screen", () => {
    expect(reslot(["a", "b", "c"], ["a", "c", "e"], new Set([1]))).toEqual(["a", "b", "c", "e"]);
    expect(reslot(["a", "b", "c"], ["a", "c", "e"], new Set())).toEqual(["a", "c", "e"]);
  });

  it("empty slots at the end are dropped", () => {
    expect(reslot(["a", "b", "c"], ["a"], new Set())).toEqual(["a"]);
  });
});
