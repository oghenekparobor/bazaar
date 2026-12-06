// GET /api/world/whales?since=<ms>: whale sightings newer than `since`, newest first, at most 20 (SPEC-UPDATE-4.md).
import { seaWhales } from "@/world/seaLive";

export const maxDuration = 30;

export async function GET(request: Request) {
  const since = Number(new URL(request.url).searchParams.get("since")) || 0;
  try {
    const whales = (await seaWhales()).filter((w) => w.at > since);
    return Response.json({ whales, readAt: Date.now() }, { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" } });
  } catch (e) {
    console.error("Whales:", e instanceof Error ? e.message : e);
    return Response.json({ error: "No sightings right now." }, { status: 502 });
  }
}
