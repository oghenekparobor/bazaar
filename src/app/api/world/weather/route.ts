// GET /api/world/weather: each watched market's wind (5-minute range against its normal) and any squall.
import { seaWeather } from "@/world/seaLive";

export const maxDuration = 30;

export async function GET() {
  try {
    return Response.json({ weather: await seaWeather(), readAt: Date.now() }, { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" } });
  } catch (e) {
    console.error("Weather:", e instanceof Error ? e.message : e);
    return Response.json({ error: "No weather right now." }, { status: 502 });
  }
}
