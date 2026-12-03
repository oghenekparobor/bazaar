// GET /api/world?sort=biggest&goods=SOL,BTC&side=long&offset=24: one page of the World map.
// GET /api/world?traders=a,b: every open plot of those traders.
import { GOODS, type Good } from "@/engine/types";
import { worldPlots } from "@/world/chain";
import { pageOf } from "@/world/plots";
import { WORLD_SORTS, type WorldSort } from "@/world/types";

export const maxDuration = 30;

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const sort = q.get("sort") as WorldSort, side = q.get("side");
  const goods = (q.get("goods") ?? "").split(",").filter((g): g is Good => GOODS.includes(g as Good));
  try {
    const { at, plots } = await worldPlots();
    const traders = (q.get("traders") ?? "").split(",").filter(Boolean).slice(0, 50);
    if (traders.length) {
      const own = plots.filter((p) => traders.includes(p.authority));
      return Response.json({ plots: own, total: own.length, nextOffset: null, readAt: at }, { headers: { "Cache-Control": "no-store" } });
    }
    const page = pageOf(plots, {
      sort: WORLD_SORTS.includes(sort) ? sort : "biggest",
      goods,
      side: side === "long" || side === "short" ? side : undefined,
      offset: Math.floor(Number(q.get("offset"))) || 0,
    }, at);
    return Response.json(page, { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=240" } });
  } catch (e) {
    console.error("World:", e instanceof Error ? e.message : e);
    return Response.json({ error: "The World could not be read right now." }, { status: 502 });
  }
}
