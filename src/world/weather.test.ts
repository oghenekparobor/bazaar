import { describe, expect, it } from "vitest";
import type { MarketWeather } from "./types";
import { seaWind, weatherOf, windLevel, type Minute } from "./weather";

/** n quiet minutes around 100, each with a high-low range of `range` (fraction). */
const quiet = (n: number, range = 0.001): Minute[] =>
  Array.from({ length: n }, (_, i) => ({ time: i * 60_000, open: 100, high: 100 * (1 + range / 2), low: 100 * (1 - range / 2), close: 100 + (i % 2 ? 0.01 : -0.01) }));

describe("weather at sea", () => {
  it("wind levels", () => {
    expect([0.5, 0.75, 1.5, 3].map(windLevel)).toEqual(["calm", "breeze", "strong", "gale"]);
  });

  it("needs an hour of history", () => {
    expect(weatherOf("SOL", quiet(30), 0)).toBeNull();
  });

  it("a normal market is a breeze with no squall", () => {
    const w = weatherOf("SOL", quiet(120), 0)!;
    expect(w.wind).toBe("breeze");
    expect(w.squall).toBeNull();
  });

  it("a wide last 5 minutes is a gale; a sharp last minute is a squall", () => {
    const m = quiet(120);
    for (const x of m.slice(-5)) Object.assign(x, { high: 101, low: 99.5 });
    m[m.length - 1].close = 99.1;
    const w = weatherOf("SOL", m, 0)!;
    expect(w.wind).toBe("gale");
    expect(w.squall).toBeCloseTo(99.1 / m[m.length - 2].close - 1, 6);
  });

  it("sea-wide wind follows the open boat, then the ticker filter, then the windiest in view", () => {
    const at = (symbol: string, windRatio: number): MarketWeather => ({ symbol, windRatio, range5m: 0.004, wind: windLevel(windRatio), squall: null, readAt: 0 });
    const all = [at("SOL", 1), at("BTC", 2), at("ETH", 4)];
    expect(seaWind(all, ["SOL", "BTC"], ["SOL", "BTC", "ETH"])?.symbol).toBe("SOL");
    expect(seaWind(all, [null, "BTC"], ["SOL"])?.symbol).toBe("BTC");
    expect(seaWind(all, [null, undefined], ["SOL", "BTC"])?.symbol).toBe("BTC");
  });
});
