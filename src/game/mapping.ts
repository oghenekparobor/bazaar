// Engine state -> what the scene shows. Pure functions (SPEC.md "Game mapping").
// Three rules: buyer queue means price, cash stack means money, flood means danger.

import { clamp01, crewOf, flood, floodRisk } from "@/engine/math";
import type { Good, Position, Side } from "@/engine/types";

export const MAX_BUYERS = 12;
/** change60s range mapped onto the crowd: -0.5% .. +0.5%. */
export const CROWD_RANGE = 0.005;

/** Crowd size: change60s from -0.5% to +0.5% maps onto 0..12 buyers, clamped. Same for both sides. */
export const crowdSize = (change60s: number) =>
  Math.round(clamp01((change60s + CROWD_RANGE) / (2 * CROWD_RANGE)) * MAX_BUYERS);

export type CrowdMood = "happy" | "angry" | "calm";

/** Happy when the price move helps the farm, angry (waving IOUs) when it hurts. */
export const crowdMood = (side: Side, change60s: number): CrowdMood => {
  if (change60s === 0) return "calm";
  const favourable = side === "long" ? change60s > 0 : change60s < 0;
  return favourable ? "happy" : "angry";
};

export type FloodStage = "none" | "clouds" | "rain" | "washed";

export const CLOUDS_AT = 0.5;
export const RAIN_AT = 0.75;

/** Flood stage from the flood value (0..1). "washed" = at liquidation. */
export const floodStage = (flood: number): FloodStage =>
  flood >= 1 ? "washed" : flood >= RAIN_AT ? "rain" : flood >= CLOUDS_AT ? "clouds" : "none";

export const CASH_STEPS = 5;

/**
 * Cash stack height, 0..4 (five steps). Coins on the desk = collateral + pnl.
 * Empty at a total loss, middle at break-even, full at double the loaded coins or more.
 */
export const cashStep = (collateralUsdc: number, unrealizedPnl: number) => {
  if (!(collateralUsdc > 0)) return 0;
  const ratio = (collateralUsdc + unrealizedPnl) / (2 * collateralUsdc);
  return Math.round(clamp01(ratio) * (CASH_STEPS - 1));
};

export type CashTone = "profit" | "loss" | "even";

export const cashTone = (unrealizedPnl: number): CashTone =>
  unrealizedPnl > 0 ? "profit" : unrealizedPnl < 0 ? "loss" : "even";

// --- crew: a farmer at the farm, plus farmhands carrying to the storefront: 1 below 5x, 2 from 5x, 3 at 20x (Market Day v11) ---

export type CrewSize = 1 | 2 | 3;

export const crewForLeverage = (leverage: number): CrewSize => crewOf(leverage);

// --- everything the scene needs for an open farm, in one object ---

export interface FarmView {
  good: Good;
  side: Side;
  /** Farmhands carrying goods to the storefront: 1 to 3 (from leverage). */
  crew: CrewSize;
  leverage: number;
  crowd: { count: number; mood: CrowdMood };
  cash: { step: number; tone: CashTone; pnl: number };
  /** value: adverse move / move to liquidation. risk: 0 until the flood line is 30% away, 1 at it (drives the island's flood). */
  flood: { value: number; stage: FloodStage; risk: number };
  /** Gutter: where the dug channel sits on the flood's path (0 = flood edge, 1 = farm), or null if none. Bell: hung or not. */
  guards: { gutter: number | null; bell: boolean };
}

/** Derive the scene's view of the open position. null when the crew has no position. */
export function deriveFarmView(position: Position | null, change60s: number): FarmView | null {
  if (!position) return null;
  const f = flood(position.side, position.entryPrice, position.markPrice, position.liqPrice);
  return {
    good: position.good,
    side: position.side,
    crew: crewForLeverage(position.leverage),
    leverage: position.leverage,
    crowd: { count: crowdSize(change60s), mood: crowdMood(position.side, change60s) },
    cash: {
      step: cashStep(position.collateralUsdc, position.unrealizedPnl),
      tone: cashTone(position.unrealizedPnl),
      pnl: position.unrealizedPnl,
    },
    flood: { value: f, stage: floodStage(f), risk: floodRisk(position.side, position.markPrice, position.liqPrice) },
    guards: {
      gutter:
        position.stopPrice == null
          ? null
          : flood(position.side, position.entryPrice, position.stopPrice, position.liqPrice) || 0.5, // no liq price: draw it midway
      bell: position.takeProfitPrice != null,
    },
  };
}

/** "1 farmhand", "2 farmhands". */
export const crewLabel = (n: CrewSize) => `${n} farmhand${n === 1 ? "" : "s"}`;
