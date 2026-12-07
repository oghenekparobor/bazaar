import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db";
import type { WorldBoat } from "./types";

const phoenix = vi.fn(() => Promise.reject(new Error("the chain was read")));
vi.mock("@/server/reads", () => ({ PHOENIX_PROGRAM: "PhoeNiX", phoenix, rpc: phoenix }));
vi.mock("@/server/db", () => ({ db: null }));

const pg = new PGlite();
const db = pg as unknown as Db;
const boat = { id: "a", authority: "w", symbol: "SOL" } as WorldBoat;
beforeEach(async () => {
  vi.resetModules();
  phoenix.mockClear();
  await pg.exec("drop schema public cascade; create schema public;");
  await pg.exec(readFileSync("db/schema.sql", "utf8"));
});
const snapshot = (ageS: number, refreshing = false) =>
  db.query(`update world_snapshot set read_at = now() - make_interval(secs => $1), boats = $2::jsonb, refreshing_until = ${refreshing ? "now() + interval '30 seconds'" : "null"} where id = 1`, [ageS, JSON.stringify([boat])]);
const worldBoats = async () => (await import("./chain")).worldBoats(db);

describe("the shared World reading", () => {
  it("serves a fresh shared reading without touching the chain", async () => {
    await snapshot(5);
    expect((await worldBoats()).boats).toEqual([boat]);
    expect(phoenix).not.toHaveBeenCalled();
  });

  it("serves the old reading while another server reads the chain", async () => {
    await snapshot(300, true);
    expect((await worldBoats()).boats).toEqual([boat]);
    expect(phoenix).not.toHaveBeenCalled();
  });

  it("takes the turn when the reading is old, and gives it back when the chain fails", async () => {
    await snapshot(300);
    expect((await worldBoats()).boats).toEqual([boat]); // the old reading, as the chain failed
    expect(phoenix).toHaveBeenCalled();
    const { rows } = await db.query<{ refreshing_until: Date | null }>("select refreshing_until from world_snapshot");
    expect(rows[0].refreshing_until).toBeNull();
  });
});
