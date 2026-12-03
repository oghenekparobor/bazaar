// Plain-language lines for wind (volatility) and the crowded row (funding): SPEC-EXPANSION.md, wording from SPEC-CORRECTION-1.md.

import type { Good, Side } from "@/engine/types";
import { crowdOf, reachOf } from "@/engine/volatility";
import { WIND } from "@/game/mapping";
import { levelOf, useGameStore, windOf } from "@/store/gameStore";
import { fa } from "./format";

/** "Wind: strong. A normal gust covers 40% of the way to burn-down." from: entry before opening, the mark while open. */
export function useWindLine(good: Good | undefined, from: number | undefined, liq: number | null) {
  const wind = useGameStore((s) => (good ? windOf(s, good) : null));
  const range = useGameStore((s) => (good ? (s.volatility[good]?.range5m ?? 0) : 0));
  const dry = useGameStore((s) => !!good && levelOf(s, good) === "thin");
  if (!wind) return "Wind: not known yet.";
  if (dry && (wind === "high" || wind === "extreme")) return "Strong wind and a dry spell: prices can jump and orders fill badly.";
  const reach = from ? reachOf(range, from, liq) : null;
  return `Wind: ${WIND[wind]}.${reach != null ? ` A normal gust right now covers ${reach >= 1 ? "all" : `${Math.max(1, Math.round(reach * 100))}%`} of the way to burn-down.` : ""}`;
}

/** Why rent is high or low, before choosing a side. perHour: rent for this trade on this side (negative: earned). */
export function crowdLine(side: Side, rate: number, intervalSec: number, perHour: number) {
  const c = crowdOf(rate, intervalSec);
  if (!c.side) return "The row is quiet: neither side is crowded.";
  const name = side === "long" ? "Produce" : "IOU";
  return c.side === side ? `${name} side is ${c.level}: you would pay about ${fa(perHour)} rent per hour.` : `${name} side is being paid: you would earn about ${fa(perHour)} per hour.`;
}

/** "the row is packed", for the rent line of an open farm. */
export const crowdReason = (side: Side, rate: number, intervalSec: number) => {
  const c = crowdOf(rate, intervalSec);
  return !c.side ? "quiet row" : c.side === side ? `the row is ${c.level}` : "the other side is crowded";
};
