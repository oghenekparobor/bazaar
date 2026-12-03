// GET /api/cron/reconcile: the nightly check. Vercel Cron calls it with CRON_SECRET (vercel.json).
import { timingSafeEqual } from "node:crypto";
import { db, transaction } from "@/server/db";
import { bazaarFills, checkFrom, knownFills, readHistory, saveWallet, walletsToCheck } from "@/server/reconcile";

export const maxDuration = 300;
/** Stop before the time limit: the rest are checked the next night, oldest first. */
const STOP_MS = 240_000;

export async function GET(request: Request) {
  const want = Buffer.from(`Bearer ${process.env.CRON_SECRET}`), got = Buffer.from(request.headers.get("authorization") ?? "");
  if (!process.env.CRON_SECRET || want.length !== got.length || !timingSafeEqual(want, got)) return new Response(null, { status: 404 });
  const start = Date.now();
  let checked = 0, skipped = 0;
  try {
    const wallets = await walletsToCheck(db, start);
    for (const wallet of wallets) {
      if (Date.now() - start > STOP_MS) break;
      try {
        const now = Date.now(), since = await checkFrom(db, wallet);
        const known = await knownFills(db, wallet);
        const h = since ? await readHistory(wallet, since) : null;
        await transaction((tx) => saveWallet(tx, wallet, h ? bazaarFills(h.rows, h.closes, known) : [], h ? known : [], !!h?.complete, now));
        checked++;
      } catch (e) {
        skipped++;
        console.error("Reconcile:", wallet, e instanceof Error ? e.message : e);
      }
    }
    return Response.json({ wallets: wallets.length, checked, skipped });
  } catch (e) {
    console.error("Reconcile:", e instanceof Error ? e.message : e);
    return new Response(null, { status: 503 });
  }
}
