import { describe, expect, it } from "vitest";
import { boatSize, hullColour, isStale, krakenStage, laneFor, sailShade } from "./seaMapping";

describe("sea mapping (SPEC-UPDATE-3.md)", () => {
  it("boat size by notional", () => {
    expect([999, 1000, 25000, 25001].map(boatSize)).toEqual(["skiff", "sloop", "sloop", "galleon"]);
  });

  it("kraken stage on the bears' thresholds", () => {
    expect([0.24, 0.25, 0.5, 0.75, 1].map(krakenStage)).toEqual(["calm", "shadow", "gripping", "wrapped", "sunk"]);
  });

  it("lane by danger, wrapped and sunk share the trench", () => {
    expect([0.1, 0.3, 0.6, 0.9, 1].map(laneFor)).toEqual([1, 2, 3, 4, 4]);
  });

  it("sail shade: plain at 0, five steps each way", () => {
    expect([0, 0.001, -0.001, 0.03, -0.07, 0.5, -0.5].map(sailShade)).toEqual([0, 1, -1, 3, -4, 5, -5]);
  });

  it("hull colour is stable per address", () => {
    const a = "7xKpQ8n2Lm5vRt3fQa9bYc4dZe6gHj1kMn";
    expect(hullColour(a)).toBe(hullColour(a));
  });

  it("hull colour reaches every value over 1,000 addresses", () => {
    const abc = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed / 2 ** 31);
    const seen = new Set<number>();
    for (let i = 0; i < 1000; i++) seen.add(hullColour(Array.from({ length: 44 }, () => abc[Math.floor(rand() * abc.length)]).join("")));
    expect([...seen].sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i));
  });

  it("stale after 5 minutes", () => {
    expect([isStale(0, 4 * 60_000 + 59_000), isStale(0, 5 * 60_000 + 1000)]).toEqual([false, true]);
  });
});
