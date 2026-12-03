import { beforeEach, describe, expect, it, vi } from "vitest";
import { builderFee, builderPartOf, sendRouted } from "./builder";
import { feeOf, liqFromMargin, marginOf } from "./math";

const cfg = { enabled: true, authority: "x", feeRate: 0.0002 };

describe("builder fee (worked example: 100 USDC, 20x, entry 200, size 10)", () => {
  it("toll on open, liquidation after it, maker fill and extra size", () => {
    const toll = (n: number, rate = 0.00035) => feeOf(n, rate) + builderFee(n, cfg);
    expect(builderFee(2000, cfg)).toBeCloseTo(0.4, 10);
    expect(toll(2000)).toBeCloseTo(1.1, 10);
    expect(liqFromMargin("long", 200, 10, marginOf(100, 0, toll(2000), 0))).toBeCloseTo(192.11, 8);
    expect(toll(2000, 0.00005)).toBeCloseTo(0.5, 10);
    expect(toll(5 * 204)).toBeCloseTo(0.561, 10);
    expect(builderFee(2000, { ...cfg, enabled: false })).toBe(0);
  });

  it("splits a conditional fill's fee only when the builder fee is in it", () => {
    expect(builderPartOf(1.03, 2000, 0.0002, 0.00035)).toBeCloseTo(0.4, 10); // 5.15 bps: discounted exchange fee + 2
    expect(builderPartOf(0.7, 2000, 0.0002, 0.00035)).toBe(0); // 3.5 bps: exchange only
  });
});

describe("sending through the builder route", () => {
  beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));
  const run = async (o: { protects: boolean; simulateFails?: string[]; sendFails?: string[]; sure?: boolean }) => {
    const sent: string[] = [];
    const result = await sendRouted<string>({
      routed: async () => "routed",
      plain: "plain",
      protects: o.protects,
      simulate: async (t) => {
        if (o.simulateFails?.includes(t)) throw new Error(`${t} refused`);
      },
      send: async (t, charged) => {
        sent.push(`${t}:${charged}`);
        if (o.sendFails?.includes(t)) throw new Error(`${t} failed`);
      },
      failedForSure: () => o.sure ?? true,
      routeDown: () => new Error("route down"),
    }).then(() => "ok", (e: Error) => e.message);
    return [result, ...sent];
  };

  it("routes when it works", async () => expect(await run({ protects: false })).toEqual(["ok", "routed:true"]));
  it("a close never depends on the route", async () => {
    expect(await run({ protects: true, simulateFails: ["routed"] })).toEqual(["ok", "plain:false"]);
    expect(await run({ protects: true, sendFails: ["routed"] })).toEqual(["ok", "routed:true", "plain:false"]);
  });
  it("never sends twice when the first order might still land", async () =>
    expect(await run({ protects: true, sendFails: ["routed"], sure: false })).toEqual(["routed failed", "routed:true"]));
  it("an open stops, and says whose fault it is", async () => {
    expect(await run({ protects: false, simulateFails: ["routed"] })).toEqual(["route down"]);
    expect(await run({ protects: false, simulateFails: ["routed", "plain"] })).toEqual(["plain refused"]);
  });
});
