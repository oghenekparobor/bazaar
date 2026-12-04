import { describe, expect, it } from "vitest";
import { marketInfo, type ListedMarket } from "./markets";

const row = (more: Partial<ListedMarket>): ListedMarket => ({ symbol: "X", marketStatus: "active", leverageTiers: [{ maxLeverage: 20 }], takerFee: 0.00035, metadata: { assetClass: "crypto" }, ...more });

describe("market list", () => {
  it("reads a stock with hours, closed now", () => {
    const m = marketInfo(row({ symbol: "NVDA", metadata: { name: "NVIDIA", assetClass: "equities", classifications: ["featured"], earningsDatesV2: [{ date: "2027-02-24", time: "amc" }], calendar: { nextMarketTransitionUtc: "2026-12-07T01:00:00Z" } }, commodityMetadata: { isAfterHours: true } }), { mark_price: 110, prev_day_mark_price: 100 });
    expect(m).toMatchObject({ name: "NVIDIA", assetClass: "equity", hasHours: true, isOpen: false, nextChangeAt: Date.parse("2026-12-07T01:00:00Z"), closedBoundPct: 0.05, earnings: [{ at: Date.parse("2027-02-24T21:00:00Z"), hour: "after" }] });
    expect(m!.dayChange).toBeCloseTo(0.1);
  });

  it("tells funds, currencies and crypto apart", () => {
    expect(marketInfo(row({ metadata: { assetClass: "equities", classifications: ["etf"] } }))?.assetClass).toBe("etf");
    expect(marketInfo(row({ metadata: { assetClass: null, classifications: ["fx"] } }))?.assetClass).toBe("fx");
    expect(marketInfo(row({}))).toMatchObject({ assetClass: "crypto", hasHours: false, isOpen: true, closedBoundPct: null });
  });

  it("leaves out markets that cannot be traded and pre-IPO markets", () => {
    expect(marketInfo(row({ marketStatus: "paused" }))).toBeNull();
    expect(marketInfo(row({ metadata: { assetClass: "equities", classifications: ["pre-ipo"] } }))).toBeNull();
  });
});
