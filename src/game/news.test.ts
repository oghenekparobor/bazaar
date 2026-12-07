import { describe, expect, it } from "vitest";
import type { MarketInfo } from "@/engine/types";
import { awayNews, closeNews, dayWord, earningsNews, hoursNews, macroNews, type Found } from "./news";

const NOW = new Date(2026, 11, 7, 15, 0).getTime(), MIN = 60_000;
const nvda = (more: Partial<MarketInfo>): MarketInfo => ({ symbol: "NVDA", name: "NVIDIA", assetClass: "equity", maxLeverage: 20, takerFeeRate: 0, makerFeeRate: 0, hasHours: true, isOpen: true, nextChangeAt: null, closedBoundPct: 0.05, mark: 1, dayChange: 0, ...more });

describe("the messenger", () => {
  it("reports a stop, a shield and a burn-down, but not a trade the player packed up", () => {
    const e = { net: -4, at: NOW, good: "ETH" };
    expect(closeNews("meat", { ...e, reason: "stopLoss" })?.line).toBe("Chief, the cattle pen has held its line and packed up. It lost 4.00 USDC.");
    expect(closeNews("meat", { ...e, reason: "bell", net: 18.4 })?.line).toContain("banked 18.40 USDC");
    expect(closeNews("meat", { ...e, reason: "liquidated" })?.line).toContain("burned down");
    expect(closeNews("meat", { ...e, reason: "manual" })).toBeNull();
  });

  it("tells of a market change from 30 minutes before", () => {
    const m = nvda({ nextChangeAt: NOW + 30 * MIN });
    expect(hoursNews("lumber", m, NOW - MIN)).toBeNull();
    expect(hoursNews("lumber", m, NOW)?.line).toBe("Chief, the tree lot's market (NVDA) closes in 30 minutes.");
    expect(hoursNews("lumber", { ...m, isOpen: false }, NOW)?.line).toContain("opens in 30 minutes");
    expect(hoursNews("lumber", m, NOW + 31 * MIN)).toBeNull();
  });

  it("gives dates the day before and on the day, each once", () => {
    const at = new Date(2026, 11, 8, 8, 30).getTime(), dates = [{ at: new Date(at).toISOString(), title: "its jobs count" }];
    expect(dayWord(at, NOW)).toBe("tomorrow");
    expect(macroNews(dates, NOW - 24 * 60 * MIN)).toEqual([]);
    const [before] = macroNews(dates, NOW), [onDay] = macroNews(dates, at - MIN);
    expect([before.line, onDay.line]).toEqual(["Chief, the kingdom announces its jobs count tomorrow. Markets may stir.", "Chief, the kingdom announces its jobs count today. Markets may stir."]);
    expect(before.id).not.toBe(onDay.id);
    expect(before.until).toBe(new Date(2026, 11, 8).getTime());
    expect(macroNews(dates, at)).toEqual([]);
    expect(earningsNews("lumber", nvda({ earnings: [{ at, hour: "after" }] }), NOW)[0].line).toBe("Chief, the owners behind the tree lot (NVDA) report their takings tomorrow after the market closes.");
  });

  it("sums up ten minutes away in one card", () => {
    const none: Found = { position: null, close: null };
    const left = { at: NOW, farms: { gold: { openedAt: 1, funding: 0.1, net: 2 }, meat: { openedAt: 2, funding: 0, net: 1 } } };
    const farms = { lumber: none, gold: { position: { openedAt: 1, fundingPaid: 1.3, netPnl: -1 }, close: null }, meat: { position: null, close: { reason: "liquidated" as const, at: NOW + MIN } } };
    expect(awayNews(left, farms, NOW + 9 * MIN)).toBeNull();
    expect(awayNews(left, farms, NOW + 10 * MIN)?.line).toBe("Chief, while you were away: the cattle pen burned down, the rent collector took 1.20 USDC and takings on your working farm went from +2.00 to −1.00 USDC.");
    expect(awayNews({ at: NOW, farms: {} }, farms, NOW + 60 * MIN)).toBeNull();
  });
});
