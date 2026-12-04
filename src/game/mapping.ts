// Engine state -> what the scene shows. Pure functions (SPEC.md "Game mapping").
// Three rules: buyer queue means price, cash stack means money, bears mean danger (bulls on a short).

import { clamp01, crewOf, danger, slipTier, stopDanger } from "@/engine/math";
import type { Good, LiquidityLevel, Position, Side } from "@/engine/types";
import type { CrowdLevel, VolatilityLevel } from "@/engine/volatility";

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

// --- danger: the attack (SPEC-CORRECTION-1.md) ---

export type DangerStage = "quiet" | "prowling" | "attacking" | "ablaze" | "destroyed";

export const dangerStage = (d: number): DangerStage => (d >= 1 ? "destroyed" : d >= 0.75 ? "ablaze" : d >= 0.5 ? "attacking" : d >= 0.25 ? "prowling" : "quiet");

/** Attackers on the path at each stage. */
export const ATTACKERS: Record<DangerStage, number> = { quiet: 0, prowling: 1, attacking: 3, ablaze: 5, destroyed: 5 };

export type Animal = "bear" | "bull";

/** The animal that matches the price direction that hurts the trade attacks; the other one guards. */
export const attackerOf = (side: Side): Animal => (side === "long" ? "bear" : "bull");
export const defenderOf = (side: Side): Animal => (side === "long" ? "bull" : "bear");

/** "Bears" / "Bulls". */
export const herd = (a: Animal) => (a === "bear" ? "Bears" : "Bulls");

/** "Bears prowling", "Farm ablaze", "Quiet". */
export const stageText = (side: Side, d: number) => {
  const st = dangerStage(d), who = herd(attackerOf(side));
  return { quiet: "Quiet", prowling: `${who} prowling`, attacking: `${who} attacking`, ablaze: "Farm ablaze", destroyed: "Burned down" }[st];
};

/** Bandits at the gate for a fill: 0 to 3, from its slippage. */
export const banditCount = slipTier;

/** What a market's liquidity looks like on its farm. */
export const RAIN: Record<LiquidityLevel, string> = { deep: "Steady rain", normal: "Light rain", thin: "Dry spell", unknown: "Liquidity unknown" };

/** Volatility is wind: each farm flies a flag. A warning only, it never moves the danger. */
export const WIND: Record<VolatilityLevel, string> = { low: "calm", normal: "a breeze", high: "strong", extreme: "a gale" };

/** Rival crews drawn on the crowded side of a farm. */
export const RIVALS: Record<CrowdLevel, number> = { quiet: 0, busy: 2, packed: 5 };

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

/** marketMax: the market's own leverage limit. The same leverage is a bigger crew on a market that allows less. */
export const crewForLeverage = (leverage: number, marketMax?: number): CrewSize => crewOf(leverage, marketMax);

// --- everything the scene needs for an open farm, in one object ---

export interface FarmView {
  good: Good;
  side: Side;
  /** Farmhands carrying goods to the storefront: 1 to 3 (from leverage). */
  crew: CrewSize;
  leverage: number;
  crowd: { count: number; mood: CrowdMood };
  cash: { step: number; tone: CashTone; pnl: number };
  /** value: adverse move / move to liquidation. stop: the guards' line on the same scale, null with no stop loss. */
  danger: { value: number; stage: DangerStage; attacker: Animal; attackers: number; defender: Animal; stop: number | null };
}

/** Derive the scene's view of the open position. null when the crew has no position. */
export function deriveFarmView(position: Position | null, change60s: number, marketMax?: number): FarmView | null {
  if (!position) return null;
  const { side, entryPrice: entry, liqPrice: liq } = position;
  const value = danger(side, entry, position.markPrice, liq), stage = dangerStage(value);
  return {
    good: position.good,
    side: position.side,
    crew: crewForLeverage(position.leverage, marketMax),
    leverage: position.leverage,
    crowd: { count: crowdSize(change60s), mood: crowdMood(position.side, change60s) },
    cash: {
      step: cashStep(position.collateralUsdc, position.unrealizedPnl),
      tone: cashTone(position.unrealizedPnl),
      pnl: position.unrealizedPnl,
    },
    danger: {
      value,
      stage,
      attacker: attackerOf(side),
      attackers: ATTACKERS[stage],
      defender: defenderOf(side),
      // No liquidation price, so no scale: the guards stand midway.
      stop: position.stopPrice == null ? null : (stopDanger(side, entry, position.stopPrice, liq) ?? 0.5),
    },
  };
}

/** "1 farmhand", "2 farmhands". */
export const crewLabel = (n: CrewSize) => `${n} farmhand${n === 1 ? "" : "s"}`;
