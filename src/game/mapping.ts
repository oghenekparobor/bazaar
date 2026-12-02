// Engine state -> what the scene shows. Pure functions (SPEC.md "Game mapping").
// Three rules: crowd means price, chest means money, flood means danger.

import { clamp01, flood } from "@/engine/math";
import type { Good, Position, Side } from "@/engine/types";

export const MAX_BUYERS = 12;
/** change60s range mapped onto the crowd: -0.5% .. +0.5%. */
export const CROWD_RANGE = 0.005;

/** Crowd size: change60s from -0.5% to +0.5% maps onto 0..12 buyers, clamped. Same for both sides. */
export const crowdSize = (change60s: number) =>
  Math.round(clamp01((change60s + CROWD_RANGE) / (2 * CROWD_RANGE)) * MAX_BUYERS);

export type CrowdMood = "happy" | "angry" | "calm";

/** Happy when the price move helps the stall, angry (waving IOUs) when it hurts. */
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

export const CHEST_STEPS = 5;

/**
 * Coin chest fill, 0..4 (five steps). Coins in the chest = collateral + pnl.
 * Empty at a total loss, middle at break-even, full at double the loaded coins or more.
 */
export const chestStep = (collateralUsdc: number, unrealizedPnl: number) => {
  if (!(collateralUsdc > 0)) return 0;
  const ratio = (collateralUsdc + unrealizedPnl) / (2 * collateralUsdc);
  return Math.round(clamp01(ratio) * (CHEST_STEPS - 1));
};

export type ChestTone = "profit" | "loss" | "even";

export const chestTone = (unrealizedPnl: number): ChestTone =>
  unrealizedPnl > 0 ? "profit" : unrealizedPnl < 0 ? "loss" : "even";

// --- everything the scene needs for an open stall, in one object ---

export interface StallView {
  good: Good;
  side: Side;
  crowd: { count: number; mood: CrowdMood };
  chest: { step: number; tone: ChestTone; pnl: number };
  flood: { value: number; stage: FloodStage };
  /** Gutter: where the dug channel sits on the flood's path (0 = flood edge, 1 = stall), or null if none. Bell: hung or not. */
  guards: { gutter: number | null; bell: boolean };
}

/** Derive the scene's view of the open position. null when the trader has no position. */
export function deriveStallView(position: Position | null, change60s: number): StallView | null {
  if (!position) return null;
  const f = flood(position.side, position.entryPrice, position.markPrice, position.liqPrice);
  return {
    good: position.good,
    side: position.side,
    crowd: { count: crowdSize(change60s), mood: crowdMood(position.side, change60s) },
    chest: {
      step: chestStep(position.collateralUsdc, position.unrealizedPnl),
      tone: chestTone(position.unrealizedPnl),
      pnl: position.unrealizedPnl,
    },
    flood: { value: f, stage: floodStage(f) },
    guards: {
      gutter:
        position.stopPrice == null
          ? null
          : flood(position.side, position.entryPrice, position.stopPrice, position.liqPrice) || 0.5, // no liq price: draw it midway
      bell: position.takeProfitPrice != null,
    },
  };
}
