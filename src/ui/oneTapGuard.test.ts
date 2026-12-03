import { describe, expect, it } from "vitest";
import { holdReason } from "./oneTapGuard";

const g = { limits: { big: 100, idle: 30, loss: 0 }, paused: false, lostDay: null };

describe("one-tap rules", () => {
  it("asks for press and hold over the limit, or over half the coins at market", () => {
    expect(holdReason({ risk: 50 }, g, 100, "today")).toBeNull();
    expect(holdReason({ risk: 51 }, g, 100, "today")).toMatch("half");
    expect(holdReason({ risk: 101 }, g, 1000, "today")).toMatch("100 USDC");
    expect(holdReason({ risk: null }, g, 0, "today")).toBeNull();
  });
  it("pauses after idle time and after the day's loss limit", () => {
    expect(holdReason({ risk: null }, { ...g, paused: true }, 100, "today")).toMatch("30 minutes");
    expect(holdReason({ risk: 1 }, { ...g, lostDay: "today" }, 100, "today")).toBeNull();
    const on = { ...g, lostDay: "today", limits: { ...g.limits, loss: 20 } };
    expect(holdReason({ risk: 1 }, on, 100, "today")).toMatch("loss");
    expect(holdReason({ risk: 1 }, on, 100, "tomorrow")).toBeNull();
  });
});
