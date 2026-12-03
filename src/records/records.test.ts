import { beforeEach, describe, expect, it } from "vitest";
import { PaperEngine } from "@/engine/paperEngine";
import type { Good, LedgerEvent, Position, PriceFeed, PriceTick } from "@/engine/types";
import { findNote, noteMargin, readNotes, saveNote, type Notes } from "./notes";
import { PaperRecords, readLedger, writeEvent } from "./paper";
import { toCoin, toCosts, toOrder, toTrade } from "./phoenix";
import { toCsv, totalsOf } from "./totals";

const storage = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

describe("paper ledger", () => {
  let now = 0, store = storage(), tick: (mark: number) => void, engine: PaperEngine;
  beforeEach(() => {
    now = 1_000_000;
    store = storage();
    const listeners: ((t: PriceTick) => void)[] = [];
    const feed = {
      subscribe: (good: Good, l: (t: PriceTick) => void) => (good === "SOL" && listeners.push(l), () => {}),
      getCandles: async () => [],
      getMaxLeverage: async () => 25,
      getTakerFeeRate: async () => 0.001,
      getFunding: async () => ({ rate: 0.01, intervalSec: 3600 }),
    } satisfies PriceFeed;
    tick = (mark) => listeners.forEach((l) => l({ good: "SOL", mark, change60s: 0, at: now }));
    engine = new PaperEngine(feed, { storage: null, now: () => now, onEvent: (e) => writeEvent(e, "friend", store) });
    tick(100);
  });
  const open = async () => {
    await engine.loadCoins(300);
    await engine.open({ good: "SOL", side: "long", collateralUsdc: 100, leverage: 5 });
  };

  it("adds up to what the engine reported, through margin, extra size and a part close", async () => {
    await open();
    now += 60_000;
    await engine.setGuards(90, 130);
    await engine.addMargin(20);
    await engine.addSize(1);
    now += 60_000;
    tick(110);
    await engine.closePart(0.5);
    now += 60_000;
    await engine.close();
    const c = engine.getState().lastClose!, l = readLedger(store), t = l.trades[0];
    expect(l.trades).toHaveLength(1);
    expect(t).toMatchObject({ market: "SOL", leverageAtOpen: 5, stakeUsdc: 120, entryPrice: 100, exitPrice: 110, size: 6, ending: "packedUp", guarded: true, copiedFrom: "friend" });
    expect(t.netResultUsdc).toBeCloseTo(c.realizedPnl - c.feesPaid - c.fundingPaid, 9);
    expect(t.fills!.map((f) => f.kind)).toEqual(["open", "increase", "partClose", "close"]);
    const total = (kind: string) => l.costs.filter((x) => x.kind === kind).reduce((s, x) => s + x.usdc, 0);
    expect(total("fee")).toBeCloseTo(c.feesPaid, 5);
    expect(total("funding")).toBeCloseTo(c.fundingPaid, 5);
    expect(c.fundingPaid).toBeGreaterThan(0);
    expect(l.coins.map((x) => [x.kind, x.usdc])).toEqual([["margin", 20], ["deposit", 300]]);
    expect(l.orders.filter((o) => o.kind === "stopLoss" || o.kind === "takeProfit").every((o) => o.state === "cancelled")).toBe(true);
  });

  it("marks the take profit filled when it ended the trade", async () => {
    await open();
    await engine.setGuards(null, 120);
    tick(121);
    const l = readLedger(store);
    expect(l.trades[0].ending).toBe("takeProfit");
    expect(l.orders.find((o) => o.kind === "takeProfit")).toMatchObject({ state: "filled", price: 120, buy: false });
  });

  it("records a liquidation once, also when two tabs report it", async () => {
    await open();
    tick(70);
    const l = readLedger(store);
    expect(l.trades[0]).toMatchObject({ ending: "liquidated" });
    expect(l.trades[0].netResultUsdc).toBeCloseTo(-100, 5);
    expect(l.coins[0]).toMatchObject({ kind: "liquidation", usdc: -100 });
    const again: LedgerEvent = { type: "closed", position: { good: "SOL", openedAt: l.trades[0].openedAt } as Position, exitPrice: 0, close: engine.getState().lastClose!, fill: null, balanceUsdc: 0 };
    writeEvent(again, null, store);
    expect(readLedger(store).trades).toHaveLength(1);
  });

  it("works with no storage or a broken save", async () => {
    expect((await new PaperRecords(null).trades()).rows).toEqual([]);
    store.setItem("bazaar.paperLedger.v1", "{oops");
    expect((await new PaperRecords(store).costs()).rows).toEqual([]);
  });
});

const none: Notes = { since: Infinity, trades: [], margins: [] };
// Trimmed rows from Phoenix's public API, 3 December 2026.
const POSITION = { positionId: "2-476337074-67-6", marketSymbol: "BTC", side: "long", openedAt: "2026-12-01T22:41:14Z", closedAt: "2026-12-03T05:38:57Z", tradesCursor: "x", closeReason: "closed", entrySize: "6.6697", avgEntryPrice: "59449.09", avgExitPrice: "59064.32", realizedPnl: "-2566.2841", fundingPayment: "-34.295", fees: "44.843929", netPnl: "-2645.423029", complete: true };

describe("Phoenix history", () => {
  it("reads a closed position: price result, costs and net agree", () => {
    const t = toTrade(POSITION, none);
    expect(t).toMatchObject({ market: "BTC", side: "long", fundingUsdc: 34.295, ending: "packedUp", leverageAtOpen: null, madeOutsideGame: false, isEstimate: false });
    expect(t.priceResultUsdc - t.feesUsdc - t.fundingUsdc).toBeCloseTo(t.netResultUsdc, 6);
  });

  it("merges the game's note and keeps the figures adding up", () => {
    const openedAt = Date.parse(POSITION.openedAt) - 40_000;
    const t = toTrade(POSITION, { ...none, since: 0, trades: [{ good: "BTC", side: "long", openedAt, leverage: 5, stakeUsdc: 80, copiedFrom: "abc", extraFeesUsdc: 2 }] });
    expect(t).toMatchObject({ leverageAtOpen: 5, stakeUsdc: 80, copiedFrom: "abc", madeOutsideGame: false, isEstimate: true });
    expect(t.priceResultUsdc - t.feesUsdc - t.fundingUsdc).toBeCloseTo(t.netResultUsdc, 6);
    expect(toTrade(POSITION, { ...none, since: 0 }).madeOutsideGame).toBe(true);
  });

  it("reads orders", () => {
    const base = { slot: 1, slotIndex: 2, eventIndex: 3, marketSymbol: "BTC", createdAt: "2026-12-03T15:17:23Z", price: "53412", intended: { side: "buy", baseQty: "10" } };
    expect(toOrder({ ...base, instructionType: "PlaceLimitOrder", orderType: "limit", status: "placed", fillBeforePlacement: { totalBaseQtyFilled: "0.005" }, currentOrderState: { filledBaseQty: "9.995", orderStatus: "filled" } })).toMatchObject({ kind: "limit", state: "filled", buy: true });
    expect(toOrder({ ...base, instructionType: "PlaceLimitOrder", orderType: "limit", status: "placed", fillBeforePlacement: { totalBaseQtyFilled: "2" }, currentOrderState: { filledBaseQty: "0", orderStatus: "cancelled" } })).toMatchObject({ state: "partly", filled: 0.2 });
    expect(toOrder({ ...base, instructionType: "ExecuteConditionalOrders", orderType: "market", status: "filled", isStopLoss: true, fillBeforePlacement: { totalBaseQtyFilled: "10" }, currentOrderState: null })).toMatchObject({ kind: "trigger", state: "filled" });
  });

  it("tells added margin from a plain deposit by the game's note", () => {
    const c = { slot: 1, slotIndex: 2, eventIndex: 3, symbol: "USDC", category: "deposit", amount: 5_000_000, balanceAfter: 25_000_000, timestamp: "2026-12-03T14:40:48Z" };
    expect(toCoin(c, none)).toMatchObject({ kind: "deposit", usdc: 5, balanceUsdc: 25 });
    expect(toCoin(c, { ...none, margins: [{ at: Date.parse(c.timestamp) - 9000, usdc: 5 }] }).kind).toBe("margin");
  });

  it("only lists costs as far back as both histories reach", () => {
    const c = toCosts({ data: [{ timestamp: "2026-12-03T10:00:00Z", fees: "1", marketSymbol: "SOL", realizedPnl: "4" }, { timestamp: "2026-12-02T10:00:00Z", fees: "1", marketSymbol: "SOL" }], hasMore: true }, { events: [{ timestamp: "2026-12-03T09:00:00Z", fundingPayment: "-2", symbol: "SOL" }, { timestamp: "2026-12-01T09:00:00Z", fundingPayment: "-2", symbol: "SOL" }] }, none);
    expect(c.since).toBe(Date.parse("2026-12-02T10:00:00Z"));
    expect(c.rows.map((r) => [r.kind, r.usdc])).toEqual([["fee", 1], ["funding", 2], ["fee", 1]]);
  });
});

describe("notes, totals and CSV", () => {
  it("fills in the same note when the trade ends", () => {
    const s = storage(), note = { good: "SOL" as const, side: "long" as const, openedAt: 5000, leverage: 5, stakeUsdc: 10, copiedFrom: "abc" };
    saveNote("me", note, s);
    saveNote("me", { ...note, leverage: 9, copiedFrom: null, slippageUsdc: 0.1, openedAt: 5400 }, s);
    noteMargin("me", 3, 7000, s);
    const n = readNotes("me", s);
    expect(n.trades).toHaveLength(1);
    expect(findNote(n, "SOL", "long", 5100)).toMatchObject({ leverage: 5, copiedFrom: "abc", slippageUsdc: 0.1 });
    expect(findNote(n, "SOL", "short", 5100)).toBeUndefined();
    expect(readNotes("other", s).trades).toEqual([]);
  });

  it("adds up totals", () => {
    const t = toTrade(POSITION, none), rows = [{ ...t, closedAt: 1, netResultUsdc: 5 }, { ...t, closedAt: 2, netResultUsdc: -3, ending: "liquidated" as const }, { ...t, closedAt: 3, netResultUsdc: 1 }, { ...t, closedAt: 4, netResultUsdc: 1 }];
    expect(totalsOf(rows)).toMatchObject({ net: 4, trades: 4, wins: 3, average: 1, liquidations: 1, safeStreak: 2, guarded: null });
    expect(totalsOf([])).toMatchObject({ trades: 0, average: 0, best: null });
  });

  it("writes CSV that a spreadsheet reads as text, not formulas", () => {
    expect(toCsv(["a", "b"], [["=1+1", -2.5], ['say "hi"', "-x"]])).toBe('"a","b"\n"\'=1+1","-2.5"\n"say ""hi""","\'-x"');
  });
});
