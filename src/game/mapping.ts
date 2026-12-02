// Engine state -> what the scene shows. Pure functions (SPEC.md "Game mapping").
// Three rules: crowd means price, chest means money, fire means danger.

import { clamp01, fire } from "@/engine/math";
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

export type FireStage = "none" | "smoke" | "flames" | "burning";

export const SMOKE_AT = 0.5;
export const FLAMES_AT = 0.75;

/** Fire stage from the fire value (0..1). "burning" = at liquidation. */
export const fireStage = (fire: number): FireStage =>
  fire >= 1 ? "burning" : fire >= FLAMES_AT ? "flames" : fire >= SMOKE_AT ? "smoke" : "none";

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
  fire: { value: number; stage: FireStage };
  /** Firebreak: where the dug line sits on the fire's path (0 = fire edge, 1 = stall), or null if none. Bell: hung or not. */
  guards: { firebreak: number | null; bell: boolean };
}

/** Derive the scene's view of the open position. null when the trader has no position. */
export function deriveStallView(position: Position | null, change60s: number): StallView | null {
  if (!position) return null;
  const f = fire(position.side, position.entryPrice, position.markPrice, position.liqPrice);
  return {
    good: position.good,
    side: position.side,
    crowd: { count: crowdSize(change60s), mood: crowdMood(position.side, change60s) },
    chest: {
      step: chestStep(position.collateralUsdc, position.unrealizedPnl),
      tone: chestTone(position.unrealizedPnl),
      pnl: position.unrealizedPnl,
    },
    fire: { value: f, stage: fireStage(f) },
    guards: {
      firebreak:
        position.stopPrice == null
          ? null
          : fire(position.side, position.entryPrice, position.stopPrice, position.liqPrice) || 0.5, // no liq price: draw it midway
      bell: position.takeProfitPrice != null,
    },
  };
}
