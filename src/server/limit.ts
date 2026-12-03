// Request limits, kept in this server's memory only: nothing about the caller is stored.
import "server-only";

const seen = new Map<string, { from: number; count: number }>();

/** True when `key` has been here more than `max` times in the last minute. */
export function tooMany(key: string, max: number, now = Date.now()): boolean {
  if (seen.size > 5000) for (const [k, v] of seen) if (now - v.from > 60_000) seen.delete(k);
  const v = seen.get(key);
  if (!v || now - v.from > 60_000) {
    seen.set(key, { from: now, count: 1 });
    return false;
  }
  return ++v.count > max;
}

export const callerOf = (r: Request) => r.headers.get("x-real-ip") ?? r.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
