// GET /api/news?symbols=SOL,NVDA,ETH: the last day's headlines for those markets. on: false while headlines are switched off.
import { connection } from "next/server";
import { db } from "@/server/db";
import { callerOf, tooMany } from "@/server/limit";
import { headlines, headlinesOn, marketKinds, marketNames } from "@/server/news";

export const maxDuration = 30;

export async function GET(request: Request) {
  await connection(); // the switch is read on every request, not once at build time
  if (!headlinesOn()) return Response.json({ on: false, items: [] }, { headers: { "Cache-Control": "public, s-maxage=60" } });
  if (await tooMany(`news ${callerOf(request)}`, 30)) return Response.json({ on: true, items: [] }, { status: 429 });
  try {
    const kinds = await marketKinds();
    const symbols = [...new Set((new URL(request.url).searchParams.get("symbols") ?? "").split(","))].filter((s) => kinds.has(s)).slice(0, 3);
    return Response.json({ on: true, items: symbols.length ? await headlines(db, symbols, kinds, Date.now(), await marketNames()) : [] }, { headers: { "Cache-Control": "public, s-maxage=15" } });
  } catch (e) {
    // The game goes on without headlines.
    console.error("News:", e instanceof Error ? e.message : e);
    return Response.json({ on: true, items: [] }, { headers: { "Cache-Control": "no-store" } });
  }
}
