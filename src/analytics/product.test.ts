import { describe, expect, it } from "vitest";
import { amountBucket, durationBucket, errorCode, resultBucket } from "./product";

describe("usage data", () => {
  it("sends ranges, not amounts", () => {
    expect([0, 10, 49.99, 250, 1000].map(amountBucket)).toEqual(["under 10", "10 to 50", "10 to 50", "250 to 1,000", "over 1,000"]);
    expect([-1, -0.1, 0, 0.1, 2].map(resultBucket)).toEqual(["large loss", "loss", "flat", "profit", "large profit"]);
    expect([0, 10 * 60_000, 90 * 60_000, 1e9].map(durationBucket)).toEqual(["under 5 minutes", "5 to 60 minutes", "1 to 24 hours", "over a day"]);
  });
  it("sends a code for an error, never its words", () => {
    expect(errorCode("You only have 12.34 USDC at home.")).toBe("not_enough_coins");
    expect(errorCode("Phoenix did not accept that: 7xKpAbc")).toBe("refused");
    expect(errorCode("something 123")).toBe("other");
  });
});
