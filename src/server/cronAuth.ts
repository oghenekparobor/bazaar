// Scheduled jobs prove themselves with CRON_SECRET, from Vercel Cron or an outside scheduler.
import "server-only";
import { timingSafeEqual } from "node:crypto";

export function isScheduler(request: Request) {
  const secret = process.env.CRON_SECRET;
  const want = Buffer.from(`Bearer ${secret}`), got = Buffer.from(request.headers.get("authorization") ?? "");
  return !!secret && want.length === got.length && timingSafeEqual(want, got);
}
