import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "./db";
import { tooMany } from "./limit";

const pg = new PGlite();
const db = pg as unknown as Db;
beforeEach(async () => {
  await pg.exec("drop schema public cascade; create schema public;");
  await pg.exec(readFileSync("db/schema.sql", "utf8"));
});
const T = Date.parse("2026-12-07T10:00:05Z");

describe("shared request limits", () => {
  it("counts every server's requests together, per minute", async () => {
    for (let i = 0; i < 3; i++) expect(await tooMany("caller 1.2.3.4", 3, db, T + i)).toBe(false);
    expect(await tooMany("caller 1.2.3.4", 3, db, T + 10)).toBe(true);
    expect(await tooMany("caller 5.6.7.8", 3, db, T + 10)).toBe(false); // someone else
    expect(await tooMany("caller 1.2.3.4", 3, db, T + 60_000)).toBe(false); // the next minute
  });

  it("stores no address in the clear", async () => {
    await tooMany("caller 1.2.3.4", 3, db, T);
    const { rows } = await db.query<{ key: string }>("select key from rate_limits");
    expect(rows).toHaveLength(1);
    expect(rows[0].key).not.toContain("1.2.3.4");
  });

  it("counts on this server alone when the database fails", async () => {
    const down = { query: () => Promise.reject(new Error("down")) } as unknown as Db;
    for (let i = 0; i < 2; i++) expect(await tooMany("caller down", 2, down, T)).toBe(false);
    expect(await tooMany("caller down", 2, down, T)).toBe(true);
  });
});
