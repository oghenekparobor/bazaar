import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import type { FillReport } from "@/analytics/types";
import type { Db } from "./db";
import history from "./fixtures/history.json";
import { PHOENIX_PROGRAM } from "./reads";
import { bazaarFills, checkFrom, knownFills, saveWallet, walletsToCheck } from "./reconcile";
import { checkTx, isSaved, parseReport, saveFill, saveTrade, type ChainTx } from "./track";

const W = "E3yZfh9n8vtmPmbQHb2FxxJmMHLjFDfWapZU9FMu8Rc2";
/** Oldest first: 0 opens, 1 is its take profit, then a manual round trip, and so on. */
const rows = [...history.fills].reverse();
const at = (end: string) => rows.findIndex((r) => history.closes.some((c) => c.closeReason === end && c.closeKey.slot === r.slot));
const reportOf = (i: number, over: Partial<FillReport> = {}): FillReport => {
  const r = rows[i], size = Math.abs(+r.baseLotsDelta), price = +r.price;
  return { type: "fill", signature: r.signature, tradeId: r.signature, wallet: W, walletKind: "external", good: "SOL", side: "long", kind: "open", fillType: "market", price, size, notionalUsdc: price * size, exchangeFeeUsdc: +r.fees, builderFeeUsdc: 0, ...over };
};
const chain = (i: number, routed = false) => ({ at: new Date(rows[i].timestamp), routed });

const pg = new PGlite();
const db = pg as unknown as Db;
const schema = readFileSync("db/schema.sql", "utf8");
beforeEach(async () => {
  await pg.exec("drop schema public cascade; create schema public;");
  await pg.exec(schema);
  await pg.exec(schema); // running it twice is harmless
});
const all = async (sql: string) => (await db.query<Record<string, unknown>>(sql)).rows;
const NOW = Date.parse("2026-12-04T03:00:00Z");
const night = async (now = NOW) => {
  const known = await knownFills(db, W);
  await saveWallet(db, W, bazaarFills(history.fills, history.closes, known), known, true, now);
};

describe("reports", () => {
  it("refuses anything that is not well formed", () => {
    expect(parseReport(reportOf(0))).not.toBeNull();
    for (const bad of [{ wallet: "x" }, { signature: W }, { price: NaN }, { price: "72" }, { notionalUsdc: 1e6 }, { good: "NOT A MARKET" }, { tradeId: rows[1].signature }]) expect(parseReport({ ...reportOf(0), ...bad })).toBeNull();
    for (const bad of [null, [], "fill", {}, { type: "trade" }]) expect(parseReport(bad)).toBeNull();
  });

  it("trusts the chain: existence, success, signer, Phoenix, age and route", () => {
    const tx = (over: Partial<ChainTx["meta"] & object> = {}, signers = 1): ChainTx => ({
      blockTime: 1000,
      meta: { err: null, innerInstructions: [{ instructions: [{ programIdIndex: 3 }] }], loadedAddresses: { writable: [], readonly: [PHOENIX_PROGRAM, "builder"] }, ...over },
      transaction: { message: { accountKeys: ["payer", W, "router"], header: { numRequiredSignatures: signers }, instructions: [{ programIdIndex: 2 }] } },
    });
    const now = 2_000_000;
    expect(checkTx(tx({}, 2), W, now, "builder")).toEqual({ at: new Date(1_000_000), routed: true });
    expect(checkTx(tx({}, 2), W, now, null)).toMatchObject({ routed: false });
    expect(checkTx(null, W, now, null)).toEqual({ problem: "not found" });
    expect(checkTx(tx({ err: {} }, 2), W, now, null)).toEqual({ problem: "failed on chain" });
    expect(checkTx(tx(), W, now, null)).toEqual({ problem: "not signed by this wallet" });
    expect(checkTx(tx({ innerInstructions: null }, 2), W, now, null)).toEqual({ problem: "not a Phoenix transaction" });
    expect(checkTx(tx({}, 2), W, now + 8 * 86_400_000, null)).toEqual({ problem: "too old" });
  });

  it("saves a fill once, with its trade and wallet", async () => {
    const r = reportOf(0);
    expect(await isSaved(db, r)).toBe(false);
    await saveFill(db, r, chain(0));
    await saveFill(db, { ...r, price: 1, size: 1 }, chain(0));
    expect(await isSaved(db, r)).toBe(true);
    expect(await all("select price::float8, check_level, builder_fee_usdc::float8 from fills")).toEqual([{ price: r.price, check_level: "signature", builder_fee_usdc: 0 }]);
    expect(await all("select trade_id from trades")).toEqual([{ trade_id: r.signature }]);
    expect(await all("select wallet from wallet_sync")).toEqual([{ wallet: W }]);
  });

  it("counts a builder fee only on a routed order, and never above the ceiling", async () => {
    await saveFill(db, reportOf(0, { builderFeeUsdc: 0.001 }), chain(0));
    await saveFill(db, reportOf(2, { builderFeeUsdc: 0.02 }), chain(2, true));
    const [a, b] = await all("select builder_fee_usdc::float8 fee, notional_usdc::float8 n from fills order by block_time");
    expect(a.fee).toBe(0);
    expect(b.fee).toBeCloseTo((b.n as number) * 0.0005, 5);
  });

  it("takes trade details only for a saved trade, and only forward", async () => {
    const who = { type: "trade", tradeId: rows[0].signature, wallet: W, walletKind: "external", good: "SOL", side: "long" } as const;
    expect(await saveTrade(db, { ...who, hadStopLoss: true })).toBe(false);
    await saveFill(db, reportOf(0), chain(0));
    expect(await saveTrade(db, { ...who, wallet: "11111111111111111111111111111111" })).toBe(false);
    expect(await saveTrade(db, { ...who, hadStopLoss: true, leverageAtOpen: 5, workers: 2 })).toBe(true);
    await saveTrade(db, { ...who, hadStopLoss: false, leverageAtOpen: 50, ending: "packedUp" });
    await saveTrade(db, { ...who, ending: "liquidated" });
    expect(await all("select had_stop_loss, leverage_at_open::float8 lev, workers, ending, ending_confirmed from trades")).toEqual([{ had_stop_loss: true, lev: 5, workers: 2, ending: "packedUp", ending_confirmed: false }]);
  });
});

describe("the nightly check", () => {
  it("finds the stop loss and take profit the browser never saw", async () => {
    for (const end of ["stopLoss", "takeProfit"]) await saveFill(db, reportOf(at(end) - 1), chain(at(end) - 1));
    expect(await walletsToCheck(db, NOW)).toEqual([W]);
    await night();
    const fills = await all("select kind, fill_type, source, check_level from fills order by block_time");
    expect(fills).toEqual([
      { kind: "open", fill_type: "market", source: "browser", check_level: "amounts" },
      { kind: "close", fill_type: "takeProfit", source: "nightly", check_level: "amounts" },
      { kind: "open", fill_type: "market", source: "browser", check_level: "amounts" },
      { kind: "close", fill_type: "stopLoss", source: "nightly", check_level: "amounts" },
    ]);
    expect(await all("select ending, ending_confirmed, had_stop_loss from trades order by opened_at")).toEqual([
      { ending: "takeProfit", ending_confirmed: true, had_stop_loss: false },
      { ending: "stopLoss", ending_confirmed: true, had_stop_loss: true },
    ]);
    expect(await checkFrom(db, W)).toBeNull();
    await night(); // again: nothing changes
    expect(await all("select kind, fill_type, source, check_level from fills order by block_time")).toEqual(fills);
  });

  it("puts Phoenix's amounts in place of wrong ones, and scales the builder fee", async () => {
    const i = at("stopLoss") - 1, r = reportOf(i);
    await saveFill(db, { ...r, size: r.size * 2, notionalUsdc: r.notionalUsdc * 2, builderFeeUsdc: r.notionalUsdc * 0.0004 }, chain(i, true));
    await night();
    const [f] = await all("select size::float8, notional_usdc::float8 n, builder_fee_usdc::float8 fee from fills where kind = 'open'");
    expect(f.size).toBeCloseTo(r.size);
    expect(f.fee).toBeCloseTo((f.n as number) * 0.0002, 5);
  });

  it("removes a report that is no fill of a Bazaar trade, but not a fresh one", async () => {
    await saveFill(db, reportOf(0, { signature: "a".repeat(87), tradeId: "a".repeat(87) }), chain(0)); // a deposit, say
    await saveFill(db, reportOf(at("stopLoss"), { kind: "close", tradeId: "b".repeat(87) }), chain(at("stopLoss"))); // closes a trade opened elsewhere
    await night(Date.parse(rows[0].timestamp) + 60_000);
    expect(await all("select 1 from fills")).toHaveLength(2);
    await night();
    expect(await all("select 1 from fills")).toHaveLength(0);
    expect(await all("select 1 from trades")).toHaveLength(0);
  });

  it("merges one order's fills at several prices, ignores other markets, and stops at a reversal", () => {
    const f = (signature: string, slot: number, before: number, after: number, price: number, marketSymbol = "SOL") => ({
      ...history.fills[0], signature, slot, eventIndex: slot, marketSymbol, instructionType: "PlaceMarketOrder", baseLotsBefore: `${before}`, baseLotsAfter: `${after}`, baseLotsDelta: `${after - before}`, price: `${price}`, fees: "1",
    });
    const known = [{ signature: "open", kind: "open", check_level: "signature", block_time: new Date(), wallet_kind: "privy" as const, notional: 1 }];
    const found = bazaarFills([f("open", 1, 0, 1, 100), f("open", 1.5, 1, 3, 130), f("nvda", 2, 0, 5, 1, "NVDA"), f("flip", 3, 3, -1, 200), f("next", 4, -1, 0, 100)], [], known);
    expect(found).toMatchObject([
      { signature: "open", kind: "open", size: 3, price: 120, exchangeFee: 2 },
      { signature: "flip", kind: "close", size: 3, notional: 600, exchangeFee: 0.75, tradeId: "open" },
    ]);
  });
});
