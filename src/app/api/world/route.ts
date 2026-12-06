// GET /api/world?sort=biggest&class=crypto&symbol=SOL&side=long&offset=24: one page of the sea, 24 boats.
// GET /api/world?traders=a,b: every open position of those traders.
import { worldBoats } from "@/world/chain";
import { pageOf, symbolsOf } from "@/world/pages";
import { WORLD_SORTS, type WorldSort } from "@/world/types";
import type { AssetClass } from "@/engine/types";

export const maxDuration = 30;

const CLASSES: readonly AssetClass[] = ["crypto", "equity", "etf", "commodity", "fx"];

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const sort = q.get("sort") as WorldSort, side = q.get("side"), assetClass = q.get("class") as AssetClass;
  try {
    const { at, boats } = await worldBoats();
    const traders = (q.get("traders") ?? "").split(",").filter(Boolean).slice(0, 50);
    if (traders.length) {
      const own = boats.filter((b) => traders.includes(b.authority));
      return Response.json({ boats: own, total: own.length, nextOffset: null, readAt: at }, { headers: { "Cache-Control": "no-store" } });
    }
    const page = pageOf(boats, {
      sort: WORLD_SORTS.includes(sort) ? sort : "biggest",
      assetClass: CLASSES.includes(assetClass) ? assetClass : undefined,
      symbol: q.get("symbol")?.toUpperCase() || undefined,
      side: side === "long" || side === "short" ? side : undefined,
      offset: Math.floor(Number(q.get("offset"))) || 0,
    }, at);
    // The tickers at sea, for the filter: only on the first page.
    const symbols = page.boats.length && Math.floor(Number(q.get("offset"))) > 0 ? undefined : symbolsOf(boats);
    return Response.json({ ...page, symbols }, { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=240" } });
  } catch (e) {
    console.error("World:", e instanceof Error ? e.message : e);
    return Response.json({ error: "The World could not be read right now." }, { status: 502 });
  }
}
