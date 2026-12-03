import { danger } from "@/engine/math";
import type { Side } from "@/engine/types";

/**
 * Danger for an account that shares margin between markets. The liquidation price can sit on the winning side of
 * entry there (losses elsewhere), where the usual formula has no meaning; use Phoenix's health ratio instead.
 */
export function accountDanger(side: Side, entry: number, mark: number, liq: number | null, health: number): number {
  if (liq == null) return 0;
  const losing = side === "long" ? liq < entry : liq > entry;
  return losing ? danger(side, entry, mark, liq) : Math.min(1, Math.max(0, health));
}
