import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { getBase58Decoder } from "@solana/kit";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { playerCode } from "@/analytics/product";
import { login, newNonce, newSession, SESSION_MS, sessionWallet } from "./admin";
import type { Db } from "./db";
import { addReceipt, breakdown, csv, daily, health, quality, rangeOf, receipts, summary, traders } from "./stats";

const person = () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const address = getBase58Decoder().decode(publicKey.export({ format: "der", type: "spki" }).subarray(12));
  return { address, sign: (m: string) => sign(null, Buffer.from(m), privateKey).toString("base64") };
};
const admin = person(), other = person();
const pg = new PGlite(), db = pg as unknown as Db, T = Date.parse("2026-12-03T12:00:00Z");
beforeEach(async () => {
  vi.stubEnv("ADMIN_WALLETS", `abc, ${admin.address}`);
  vi.stubEnv("ADMIN_SESSION_SECRET", "s".repeat(64));
  await pg.exec("drop schema public cascade; create schema public;");
  await pg.exec(readFileSync("db/schema.sql", "utf8"));
});
const enter = async (p = admin, o: { site?: string; now?: number; signature?: string; by?: typeof admin } = {}) => {
  const { nonce, message } = await newNonce(db, "bazaar.test", p.address, T);
  return login(db, o.site ?? "bazaar.test", p.address, nonce, o.signature ?? (o.by ?? p).sign(message), o.now ?? T + 1000);
};

describe("admin sign-in", () => {
  it("lets an admin wallet in, and nobody else", async () => {
    expect(await enter()).toBe("ok");
    expect(await enter(other)).toBe("no");
    expect(await enter(admin, { by: other })).toBe("no");
    expect(await enter(admin, { signature: "" })).toBe("no");
  });
  it("refuses a signature made for another site, and a late or used code", async () => {
    expect(await enter(admin, { site: "evil.test" })).toBe("no");
    expect(await enter(admin, { now: T + 6 * 60_000 })).toBe("no");
    const { nonce, message } = await newNonce(db, "bazaar.test", admin.address, T), s = admin.sign(message);
    expect(await login(db, "bazaar.test", other.address, nonce, s, T)).toBe("no");
    expect(await login(db, "bazaar.test", admin.address, nonce, s, T)).toBe("ok");
    expect(await login(db, "bazaar.test", admin.address, nonce, s, T)).toBe("no");
  });
  it("pauses a wallet after five refusals, but nobody can lock an admin out", async () => {
    for (let i = 0; i < 5; i++) expect(await enter(other)).toBe("no");
    expect(await enter(other)).toBe("paused");
    for (let i = 0; i < 8; i++) await enter(admin, { by: other });
    expect(await enter()).toBe("ok");
  });
  it("keeps a session for 12 hours, and ends it when the wallet leaves the list", () => {
    const token = newSession(admin.address, T);
    expect(sessionWallet(token, T + 1000)).toBe(admin.address);
    expect(sessionWallet(token, T + SESSION_MS)).toBeNull();
    for (const bad of [undefined, "", "a.b", token.replace(/.$/, (c) => (c === "0" ? "1" : "0")), token.replace(admin.address, other.address)]) expect(sessionWallet(bad, T)).toBeNull();
    vi.stubEnv("ADMIN_WALLETS", "");
    expect(sessionWallet(token, T + 1000)).toBeNull();
    vi.stubEnv("ADMIN_WALLETS", admin.address);
    vi.stubEnv("ADMIN_SESSION_SECRET", "");
    expect(sessionWallet(token, T + 1000)).toBeNull();
    expect(() => newSession(admin.address)).toThrow();
  });
});

describe("the numbers", () => {
  const fill = (id: string, at: string, wallet: string, kind: string, usdc: number, over = "'signature'") =>
    db.query(`insert into fills values ($1, $2, $3, 'external', 'SOL', 'long', $4, 'market', 100, $5::numeric / 100, $5, 0.1, $5::numeric * 0.0002, 'x' || $3, ${over}, 'browser')`, [id, at, wallet, kind, usdc]);
  beforeEach(async () => {
    await fill("1", "2026-11-20T10:00:00Z", "ann", "open", 1000, "'amounts'");
    await fill("2", "2026-12-02T23:59:59Z", "ann", "close", 1100);
    await fill("3", "2026-12-03T00:00:00Z", "bob", "open", 500);
    await db.query("insert into trades (trade_id, wallet, wallet_kind, good, side, opened_at, ended_at, leverage_at_open, had_stop_loss, ending) values ('xann','ann','external','SOL','long','2026-11-20T10:00Z','2026-12-02T23:59:59Z',20,true,'liquidated'), ('xbob','bob','external','SOL','long','2026-12-03T00:00Z',null,5,false,null)");
  });
  const day = { from: new Date("2026-12-03"), to: new Date("2026-12-04") }, week = { from: new Date("2026-11-27"), to: new Date("2026-12-04") };

  it("counts traders, volume and fees by UTC day", async () => {
    const s = await summary(db, week, T);
    expect(s.today).toEqual({ traders: 1, trades: 1, fills: 1, volume: 500, fees: 0.1, new_traders: 1 });
    expect(s.week).toEqual({ traders: 2, trades: 1, fills: 2, volume: 1600, fees: 0.32, new_traders: 1 });
    expect(s.month).toMatchObject({ traders: 2, trades: 2, volume: 2600, new_traders: 2 });
    expect((await daily(db, week)).slice(-3)).toEqual([{ day: "2026-12-01", volume: 0, traders: 0 }, { day: "2026-12-02", volume: 1100, traders: 1 }, { day: "2026-12-03", volume: 500, traders: 1 }]);
    expect(await daily(db, week)).toHaveLength(7);
  });
  it("shows player health, breakdown, traders and data quality", async () => {
    expect(await health(db, week)).toMatchObject({ now: { ended: 1, stop_loss: 1, burned_down: 1, opened: 1, high_leverage: 0 }, before: { ended: 0, stop_loss: null, high_leverage: 1 } });
    expect((await breakdown(db, week)).good).toEqual([{ name: "SOL", volume: 1600, trades: 1, fills: 2 }]);
    const t = await traders(db, week, new URLSearchParams("sort=volume; drop table fills"));
    expect(t.rows).toMatchObject([{ wallet: "ann", volume: 1100, trades: 0, burned: 1 }, { wallet: "bob", volume: 500 }]);
    expect(t.rows[0].code).toBe(await playerCode("ann"));
    expect(await quality(db, { from: new Date("2026-11-01"), to: day.to })).toMatchObject({ unmatched: 1600 / 2600, routed: 0, last_run: null });
  });
  it("sets payments beside expected fees", async () => {
    expect((await receipts(db)).waiting).toEqual([{ from: "2026-12-01", to: "2026-12-31", expected: 0.32 }, { from: "2026-11-01", to: "2026-11-30", expected: 0.2 }]);
    expect(await addReceipt(db, { from: "2026-11-01", to: "2026-11-30", received: 0.19, note: "first" }, admin.address)).toBe(true);
    for (const bad of [null, {}, { from: "2026-11-31", to: "2026-12-01", received: 1 }, { from: "2026-12-02", to: "2026-12-01", received: 1 }, { from: "2026-12-01", to: "2026-12-01", received: "1" }]) expect(await addReceipt(db, bad, "x")).toBe(false);
    const r = await receipts(db);
    expect(r.waiting).toHaveLength(1);
    expect(r.paid).toMatchObject([{ from: "2026-11-01", to: "2026-11-30", received: 0.19, expected: 0.2, note: "first" }]);
  });
  it("exports fills and trades, and nothing else", async () => {
    const text = (await csv(db, "fills", week))!;
    expect(text.split("\n")).toHaveLength(4);
    expect(text).toContain("2026-12-02T23:59:59.000Z");
    expect(await csv(db, "admin_logins", week)).toBeNull();
  });
  it("reads dates strictly", () => {
    expect(rangeOf(new URLSearchParams("from=2026-12-01&to=2026-12-03"), T)).toEqual({ from: new Date("2026-12-01"), to: new Date("2026-12-04") });
    expect(rangeOf(new URLSearchParams(), T)).toEqual({ from: new Date("2026-11-04"), to: new Date("2026-12-04") });
    for (const bad of ["from=x", "from=2026-13-01", "from=2026-12-05&to=2026-12-01", "from=0001-01-01"]) expect(rangeOf(new URLSearchParams(bad), T)).toBeNull();
  });
});
