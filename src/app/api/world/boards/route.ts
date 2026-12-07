// GET /api/world/boards: Richest harvest, Best return, Longest safe streak, for traders seen at sea. Hourly.
import { seaBoards } from "@/world/boardsLive";

export const maxDuration = 30;

export function GET() {
  try {
    const boards = seaBoards();
    // Still reading the traders: ask again shortly.
    if (!boards) return Response.json({ pending: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
    return Response.json(boards, { headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=3600" } });
  } catch (e) {
    console.error("Boards:", e instanceof Error ? e.message : e);
    return Response.json({ error: "The boards could not be read right now." }, { status: 502 });
  }
}
