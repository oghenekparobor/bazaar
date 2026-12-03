// Pure trading maths from SPEC.md ("Game mapping" formulas, "Paper engine").
// No I/O, no state. The scene never does maths: it reads the results of these.

import type { Side } from "./types";

/** Maintenance margin used by the paper engine. */
export const MAINTENANCE_MARGIN = 0.01;

/** Load sizes: backpack, donkey cart, caravan. */
export const LOAD_SIZES = { backpack: 1, cart: 5, caravan: 20 } as const;
export type LoadSize = keyof typeof LOAD_SIZES;

/** Stack choices (leverage) on the trade sheet, Market Day design. */
export const STACKS = [1, 2, 5, 10] as const;

/** Gutter and bell presets: a move of this share of the entry price, against (gutter) or with (bell) the position. */
export const GUARD_STEPS = [0.02, 0.05, 0.1] as const;

/** Gutter (stop loss) price a share `pct` of the entry price against the position. */
export const gutterAt = (side: Side, entry: number, pct: number) => (side === "long" ? entry * (1 - pct) : entry * (1 + pct));

/** Bell (take profit) price a share `pct` of the entry price in the position's favour. */
export const bellAt = (side: Side, entry: number, pct: number) => (side === "long" ? entry * (1 + pct) : entry * (1 - pct));

/** Distance to the flood (liquidation) at which the flood starts to rise: 30% of the price. */
export const FLOOD_RISE = 0.3;

/**
 * Flood risk for the island and the HUD bar, 0..1: 0 while the liquidation price is 30% or more away, 1 at it.
 * 0 when there is no liquidation price (e.g. 1x long).
 */
export const floodRisk = (side: Side, mark: number, liq: number) => {
  const d = distanceToFloodPct(side, mark, liq);
  return d == null ? 0 : clamp01(1 - d / 100 / FLOOD_RISE);
};

/** True when a gutter price sits at or past the flood line, so the flood would reach the farm first. */
export const gutterPastFlood = (side: Side, stop: number, liq: number) => liq > 0 && (side === "long" ? stop <= liq : stop >= liq);

/** (Debug page) share of loaded coins the player accepts losing (gutter) or wants to gain (bell). */
export const GUTTER_PRESETS = [0.25, 0.5, 0.75] as const;
export const BELL_PRESETS = [0.25, 0.5, 1.0] as const;

/** Leverage actually used: the load size, capped at the market maximum. */
export const effectiveLeverage = (requested: number, marketMax: number) => Math.min(requested, marketMax);

export const notional = (collateralUsdc: number, leverage: number) => collateralUsdc * leverage;

/** Position size in units of the good. */
export const positionSize = (collateralUsdc: number, leverage: number, entryPrice: number) =>
  notional(collateralUsdc, leverage) / entryPrice;

export const pnl = (side: Side, size: number, entry: number, mark: number) =>
  side === "long" ? size * (mark - entry) : size * (entry - mark);

/** Paper-engine liquidation price. */
export const liqPrice = (side: Side, entry: number, leverage: number, m = MAINTENANCE_MARGIN) =>
  side === "long" ? entry * (1 - 1 / leverage + m) : entry * (1 + 1 / leverage - m);

/**
 * Flood: adverse move so far / adverse move to liquidation, clamped 0..1.
 * Returns 0 when there is no meaningful liquidation price (Phoenix reports -1 when none,
 * and a long's liquidation price can be ≤ 0 at low leverage).
 */
export const flood = (side: Side, entry: number, mark: number, liq: number) => {
  const distance = side === "long" ? entry - liq : liq - entry;
  if (!(liq > 0) || !(distance > 0)) return 0;
  const adverse = side === "long" ? entry - mark : mark - entry;
  return clamp01(adverse / distance);
};

/** Gutter (stop loss) price for losing share f of the loaded coins. */
export const stopPrice = (side: Side, entry: number, leverage: number, f: number) =>
  side === "long" ? entry * (1 - f / leverage) : entry * (1 + f / leverage);

/** Bell (take profit) price for gaining share g of the loaded coins. */
export const takeProfitPrice = (side: Side, entry: number, leverage: number, g: number) =>
  side === "long" ? entry * (1 + g / leverage) : entry * (1 - g / leverage);

/** True when the mark has reached the bell (take profit). */
export const bellHit = (side: Side, mark: number, tp: number | null) =>
  tp != null && (side === "long" ? mark >= tp : mark <= tp);

/** True when the mark has reached the gutter (stop loss). */
export const gutterHit = (side: Side, mark: number, stop: number | null) =>
  stop != null && (side === "long" ? mark <= stop : mark >= stop);

/** True when the mark has reached the liquidation price. */
export const liquidationHit = (side: Side, mark: number, liq: number) =>
  liq > 0 && (side === "long" ? mark <= liq : mark >= liq);

/** Percent move left before liquidation, for the HUD. null when there is no liquidation price. */
export const distanceToFloodPct = (side: Side, mark: number, liq: number) => {
  if (!(liq > 0) || !(mark > 0)) return null;
  const d = side === "long" ? (mark - liq) / mark : (liq - mark) / mark;
  return Math.max(0, d * 100);
};

/** Price change over a window: (mark now / mark then) - 1. */
export const change = (now: number, then: number) => (then > 0 ? now / then - 1 : 0);

export const clamp01 = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);
