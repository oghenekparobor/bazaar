// Pure trading maths from SPEC.md ("Game mapping" formulas, "Paper engine").
// No I/O, no state. The scene never does maths: it reads the results of these.

import type { LiquidityLevel, Position, Side } from "./types";

/** Maintenance margin used by the paper engine. */
export const MAINTENANCE_MARGIN = 0.01;

/** Load sizes: backpack, donkey cart, caravan. */
export const LOAD_SIZES = { backpack: 1, cart: 5, caravan: 20 } as const;
export type LoadSize = keyof typeof LOAD_SIZES;

/** Bell (take profit) presets: a move of this share of the entry price in the position's favour. */
export const GUARD_STEPS = [0.02, 0.05, 0.1] as const;

/** Bell (take profit) price a share `pct` of the entry price in the position's favour. */
export const bellAt = (side: Side, entry: number, pct: number) => (side === "long" ? entry * (1 + pct) : entry * (1 - pct));

/** True when a stop loss price sits at or past the liquidation line, so liquidation would come first. */
export const stopPastLiq = (side: Side, stop: number, liq: number) => liq > 0 && (side === "long" ? stop <= liq : stop >= liq);

/** Share of loaded coins the player accepts losing (stop loss) or, on the debug page, wants to gain (bell). */
export const STOP_PRESETS = [0.25, 0.5, 0.75] as const;
export const BELL_PRESETS = [0.25, 0.5, 1.0] as const;

/** Leverage actually used: the load size, capped at the market maximum. */
export const effectiveLeverage = (requested: number, marketMax: number) => Math.min(requested, marketMax);

export const opposite = (s: Side): Side => (s === "long" ? "short" : "long");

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
 * Danger: adverse move so far / adverse move to liquidation, clamped 0..1.
 * Returns 0 when there is no meaningful liquidation price (Phoenix reports -1 when none,
 * and a long's liquidation price can be ≤ 0 at low leverage).
 */
export const danger = (side: Side, entry: number, mark: number, liq: number) => {
  const distance = side === "long" ? entry - liq : liq - entry;
  if (!(liq > 0) || !(distance > 0)) return 0;
  const adverse = side === "long" ? entry - mark : mark - entry;
  return clamp01(adverse / distance);
};

/**
 * Danger value at the stop price, 0..1: how far along the way to liquidation the position closes.
 * null when there is no stop loss. With no liquidation price there is no scale, so also null.
 */
export const stopDanger = (side: Side, entry: number, stop: number | null, liq: number) =>
  stop == null || !(liq > 0) ? null : danger(side, entry, stop, liq);

/** Stop loss price for losing share f of the loaded coins. */
export const stopPrice = (side: Side, entry: number, leverage: number, f: number) =>
  side === "long" ? entry * (1 - f / leverage) : entry * (1 + f / leverage);

/** Stop price for losing share f of the coins loaded on an open position. */
export const stopLossFor = (p: Pick<Position, "side" | "entryPrice" | "size" | "collateralUsdc">, f: number) =>
  stopPrice(p.side, p.entryPrice, (p.size * p.entryPrice) / p.collateralUsdc, f);

/** Bell (take profit) price for gaining share g of the loaded coins. */
export const takeProfitPrice = (side: Side, entry: number, leverage: number, g: number) =>
  side === "long" ? entry * (1 + g / leverage) : entry * (1 - g / leverage);

/** True when the mark has reached the bell (take profit). */
export const bellHit = (side: Side, mark: number, tp: number | null) =>
  tp != null && (side === "long" ? mark >= tp : mark <= tp);

/** True when the mark has reached the stop loss. */
export const stopHit = (side: Side, mark: number, stop: number | null) =>
  stop != null && (side === "long" ? mark <= stop : mark >= stop);

/** True when the mark has reached the liquidation price. */
export const liquidationHit = (side: Side, mark: number, liq: number) =>
  liq > 0 && (side === "long" ? mark <= liq : mark >= liq);

/** Percent move left before liquidation, for the HUD. null when there is no liquidation price. */
export const distanceToLiqPct = (side: Side, mark: number, liq: number) => {
  if (!(liq > 0) || !(mark > 0)) return null;
  const d = side === "long" ? (mark - liq) / mark : (liq - mark) / mark;
  return Math.max(0, d * 100);
};

/** Price change over a window: (mark now / mark then) - 1. */
export const change = (now: number, then: number) => (then > 0 ? now / then - 1 : 0);

export const clamp01 = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

// --- SPEC-ADDONS.md: fees (fees), slippage (slippage), rent (funding), added margin (added margin) ---

/** PAPER_TAKER_FEE: used when the Phoenix taker rate cannot be read (3.5 bps, its published base rate). */
export const PAPER_TAKER_FEE = 0.00035;
/** Seconds between rent collector visits. */
export const RENT_VISIT_SEC = 300;
/** Added-margin presets: share of the coins first loaded. */
export const MARGIN_STEPS = [0.25, 0.5, 1] as const;

/**
 * Liquidation price from margin (SPEC-ADDONS.md "Formulas"):
 *   long  = entry * (1 + m) - margin / size,  short = entry * (1 - m) + margin / size
 * margin = collateral + added margin - fees - funding. With none of those it equals liqPrice(side, entry, leverage).
 * Returns 0 (no liquidation line) when a long's line would sit at or below 5% of entry.
 */
export const liqFromMargin = (side: Side, entry: number, size: number, margin: number, m = MAINTENANCE_MARGIN) => {
  if (!(size > 0)) return 0;
  const l = side === "long" ? entry * (1 + m) - margin / size : entry * (1 - m) + margin / size;
  return l <= entry * 0.05 ? 0 : l;
};

/** Margin left behind the position: what moves the liquidation line. */
export const marginOf = (collateral: number, added: number, fees: number, funding: number) => collateral + added - fees - funding;

/** Profit after costs: price result minus fees and rent. */
export const netPnl = (unrealized: number, fees: number, funding: number) => unrealized - fees - funding;

/** Fallback rates (SPEC-UPDATE-4.md Part B) when Phoenix's own cannot be read: 3.5 bps to take, 0.5 bps to rest. */
export const PAPER_TAKER_FEE_RATE = PAPER_TAKER_FEE;
export const PAPER_MAKER_FEE_RATE = 0.00005;

type Rates = { takerFeeRate: number; makerFeeRate: number };
/** Phoenix's toll on a fill: the maker rate for a trap that rested, the taker rate for the rest. */
export const feeFor = (notionalUsdc: number, liquidity: "maker" | "taker", m: Rates) => notionalUsdc * (liquidity === "maker" ? m.makerFeeRate : m.takerFeeRate);
/** What a trap saves on the toll, if price reaches it. */
export const trapSaving = (notionalUsdc: number, m: Rates) => feeFor(notionalUsdc, "taker", m) - feeFor(notionalUsdc, "maker", m);

/** Has the price come to a trap? A long's trap springs at or below its price, a short's at or above. */
export const trapHit = (side: Side, mark: number, price: number) => (side === "long" ? mark <= price : mark >= price);

/** Fee: notional * takerFeeRate. */
export const feeOf = (notionalUsdc: number, takerFeeRate: number) => notionalUsdc * takerFeeRate;

/** Funding accrued over elapsedSec (positive rate: longs pay). Positive = the player pays. */
export const fundingOf = (side: Side, notionalUsdc: number, rate: number, elapsedSec: number, intervalSec: number) =>
  intervalSec > 0 ? (side === "long" ? 1 : -1) * notionalUsdc * rate * Math.max(0, elapsedSec) / intervalSec : 0;

/** Rent per hour at the current rate. Positive = paying. */
export const rentPerHour = (side: Side, notionalUsdc: number, rate: number, intervalSec: number) => fundingOf(side, notionalUsdc, rate, 3600, intervalSec);

/** Adverse move of a fill against the quoted price: buy = fill - expected, sell = expected - fill. Negative is a better fill. */
export const adverseMove = (buy: boolean, expected: number, fill: number) => (buy ? fill - expected : expected - fill);

/** Slippage in basis points of the expected price (can be negative: price improvement). */
export const slippageBps = (buy: boolean, expected: number, fill: number) => (expected > 0 ? (adverseMove(buy, expected, fill) / expected) * 10_000 : 0);

/** Slippage cost in USDC: max(0, adverseMove) * size. */
export const slippageUsdc = (buy: boolean, expected: number, fill: number, size: number) => Math.max(0, adverseMove(buy, expected, fill)) * size;

/** Slippage tier 0..3: under 1 bp none, 1–5 one, 5–20 two, over 20 three. */
export const slipTier = (bps: number) => (bps < 1 ? 0 : bps < 5 ? 1 : bps < 20 ? 2 : 3);

// --- SPEC-UPDATE-1.md: leverage by asset ---

/** The largest leverage the game offers on any market, for the player's safety. */
export const MAX_GAME_LEVERAGE = 20;

export const gameMax = (marketMax: number) => Math.min(marketMax, MAX_GAME_LEVERAGE);

/** Leverage for a crew of one, two and three on a market with this maximum. */
export const crewLeverage = (marketMax: number): [number, number, number] => {
  const top = gameMax(marketMax);
  return [1, Math.min(top, Math.max(2, Math.round(top / 4))), top];
};

/** Crew drawn for a leverage, as a share of what the market allows in the game. */
export const crewOf = (leverage: number, marketMax = MAX_GAME_LEVERAGE): 1 | 2 | 3 => {
  const share = leverage / gameMax(marketMax);
  return leverage <= 1 || share < 0.15 ? 1 : share <= 0.5 ? 2 : 3;
};

/**
 * The largest order `collateral` can back when the trade stands alone: Phoenix needs notional / marketMax as margin,
 * and the fee and the slippage come out of the same coins first.
 */
export const roomFor = (collateral: number, leverage: number, marketMax: number, feeRate: number, slipRate: number) =>
  Math.min(collateral * leverage, collateral / (1 / marketMax + feeRate + Math.max(0, slipRate) + 0.0005));

// --- SPEC-CORRECTION-1.md: liquidity ---

/** Reference order for a market's liquidity level. */
export const LIQUIDITY_REF_USDC = 10_000;

/** Slippage of the reference order in bps, the worse of buying and selling. null when either side of the book is too thin to fill it. */
export const refSlipBps = (mark: number, avgBuy: number | null, avgSell: number | null) =>
  !(mark > 0) || avgBuy == null || avgSell == null ? null : Math.max(slippageBps(true, mark, avgBuy), slippageBps(false, mark, avgSell));

export const liquidityLevel = (bps: number | null): LiquidityLevel => (bps == null ? "unknown" : bps < 2 ? "deep" : bps <= 10 ? "normal" : "thin");
