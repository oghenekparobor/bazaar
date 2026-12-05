// GET /api/cron/news: fetches headlines for every market players have on their farms, once for all of them.
// Call it every minute with "Authorization: Bearer CRON_SECRET" (an outside scheduler: Vercel Hobby runs crons once a day).
import { db } from "@/server/db";
import { isScheduler } from "@/server/cronAuth";
import { headlinesOn, marketKinds, marketNames, refreshWatched } from "@/server/news";

export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isScheduler(request)) return new Response(null, { status: 404 });
  if (!headlinesOn()) return Response.json({ on: false });
  try {
    return Response.json({ on: true, markets: await refreshWatched(db, await marketKinds(), Date.now(), await marketNames()) });
  } catch (e) {
    console.error("News job:", e instanceof Error ? e.message : e);
    return new Response(null, { status: 503 });
  }
}
export const POST = GET;
