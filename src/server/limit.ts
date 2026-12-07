// Request limits, shared by every server through the database: a count per caller per minute, under a keyed hash, deleted within minutes.
// Without a database (local play) or when it cannot be reached, each server counts on its own.
import "server-only";
import { createHmac } from "node:crypto";
import { db, type Db } from "./db";

const WINDOW_MS = 60_000;

const here = new Map<string, { from: number; count: number }>();
/** This server's own count: the fallback. */
export function tooManyHere(key: string, max: number, now = Date.now()): boolean {
  if (here.size > 5000) for (const [k, v] of here) if (now - v.from > WINDOW_MS) here.delete(k);
  const v = here.get(key);
  if (!v || now - v.from > WINDOW_MS) {
    here.set(key, { from: now, count: 1 });
    return false;
  }
  return ++v.count > max;
}

/** The stored key: no address or wallet in the clear. The database password is a secret every server already holds. */
const hashed = (key: string) => createHmac("sha256", process.env.RATE_LIMIT_SECRET || process.env.DATABASE_URL || "local").update(key).digest("base64url").slice(0, 32);

/** True when `key` has been here more than `max` times this minute, counted across every server. */
export async function tooMany(key: string, max: number, store: Db | null = process.env.DATABASE_URL ? db : null, now = Date.now()): Promise<boolean> {
  if (store)
    try {
      const window = new Date(now - (now % WINDOW_MS));
      const { rows } = await store.query<{ count: number }>(
        `insert into rate_limits (key, window_start, count) values ($1, $2, 1)
         on conflict (key) do update set
           count = case when rate_limits.window_start = excluded.window_start then rate_limits.count + 1 else 1 end,
           window_start = excluded.window_start
         returning count`,
        [hashed(key), window],
      );
      if (Math.random() < 0.02) store.query("delete from rate_limits where window_start < $1", [new Date(now - 2 * WINDOW_MS)]).catch(() => {});
      return Number(rows[0].count) > max;
    } catch (e) {
      console.error("Rate limit:", e instanceof Error ? e.message : e);
    }
  return tooManyHere(key, max, now);
}

/**
 * The caller's address. On Vercel both headers are set by Vercel's own edge, which overwrites what the client sent.
 * Behind any other proxy, make sure it does the same, or callers can name their own address.
 */
export const callerOf = (r: Request) => r.headers.get("x-real-ip") ?? r.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
