// Pure helpers for the live engine: Phoenix units <-> game numbers, reading the trader snapshot,
// why a position ended, and plain-language errors. Kept free of SDK calls so they can be tested.

import { netPnl, pnl } from "./math";
import type { CloseReason, FarmId, Good, PartClose, Position, Side } from "./types";

export interface MarketParams {
  symbol: Good;
  tickSize: number; // quote lots per base lot per tick
  baseLotsDecimals: number;
  marketPubkey: string;
}

/** Ticks -> USD. Checked on mainnet: SOL tickSize 100, baseLotsDecimals 2, 7447 ticks = $74.47. */
export const ticksToUsd = (ticks: number | string, m: Pick<MarketParams, "tickSize" | "baseLotsDecimals">) =>
  (Number(ticks) * m.tickSize * 10 ** m.baseLotsDecimals) / 1e6;

/** Base lots -> units of the good (SOL baseLotsDecimals 2: 5 lots = 0.05 SOL). */
export const lotsToUnits = (lots: number | string, m: Pick<MarketParams, "baseLotsDecimals">) =>
  Number(lots) / 10 ** m.baseLotsDecimals;

/** Size for an open, rounded down to whole lots. Returns 0 when below one lot (Phoenix's minimum order). */
export const sizeInLots = (collateralUsdc: number, leverage: number, mark: number, m: Pick<MarketParams, "baseLotsDecimals">) =>
  mark > 0 ? Math.floor(((collateralUsdc * leverage) / mark) * 10 ** m.baseLotsDecimals + 1e-9) : 0;

/** A TokenAmount's `ui` string ("1,234.5") as a number. */
export const uiNumber = (ui: string | undefined | null) => {
  if (ui == null) return NaN;
  const n = parseFloat(ui.replace(/,/g, ""));
  return Number.isFinite(n) ? n : NaN;
};

/** What the game remembers about a live open that the chain does not: coins loaded and load size. */
export interface LiveOpenRecord {
  good: Good;
  side: Side;
  collateralUsdc: number;
  leverage: number;
  openedAt: number;
  // --- SPEC-ADDONS.md: costs the chain does not keep per position ---
  /** Mark the player saw when they clicked Start harvest. */
  expectedPrice?: number;
  feesPaid?: number;
  builderFeesPaid?: number;
  /** True when the opening fee was computed from the taker rate, not read from the fill. */
  feeEstimate?: boolean;
  slippageUsdc?: number;
  addedMarginUsdc?: number;
  /** Funding estimated from the hourly rate, collected by the rent collector. Positive = paid. */
  fundingPaid?: number;
  rentLastAt?: number;
  rentNextAt?: number;
  partsClosed?: PartClose[];
  /** Signature of the opening transaction. */
  tradeId?: string;
}

export interface SnapshotPositionInput {
  symbol: string;
  basePositionLots: string;
  entryPriceTicks: string;
  entryPriceUsd?: string;
  conditionalTakeProfitTriggers?: { trigger: { triggerPriceTicks: string }; status: string }[];
  conditionalStopLossTriggers?: { trigger: { triggerPriceTicks: string }; status: string }[];
}

/**
 * Build the game's Position from a Phoenix position row.
 * Collateral and leverage come from the record saved at open; if it is missing (opened elsewhere,
 * or storage cleared), the whole account collateral is treated as the load.
 */
export function toPosition(
  row: SnapshotPositionInput,
  m: MarketParams,
  opts: { mark: number | undefined; liqUi: string | undefined; accountCollateral: number; record: LiveOpenRecord | null; now: number },
): Position | null {
  const lots = Number(row.basePositionLots);
  if (!Number.isFinite(lots) || lots === 0) return null;
  const side: Side = lots > 0 ? "long" : "short";
  const size = Math.abs(lotsToUnits(lots, m));
  const entryPrice = row.entryPriceUsd != null ? Number(row.entryPriceUsd) : ticksToUsd(row.entryPriceTicks, m);
  const markPrice = opts.mark ?? entryPrice;
  const liq = uiNumber(opts.liqUi);
  const record = opts.record && opts.record.good === m.symbol && opts.record.side === side ? opts.record : null;
  const collateralUsdc = record?.collateralUsdc ?? opts.accountCollateral;
  const leverage = record?.leverage ?? (collateralUsdc > 0 ? Math.max(1, Math.round((size * entryPrice) / collateralUsdc)) : 1);
  const active = (t: { status: string }) => t.status === "active";
  const stop = row.conditionalStopLossTriggers?.find(active);
  const tp = row.conditionalTakeProfitTriggers?.find(active);
  const feesPaid = record?.feesPaid ?? 0, fundingPaid = record?.fundingPaid ?? 0;
  const unrealizedPnl = pnl(side, size, entryPrice, markPrice);
  return {
    good: m.symbol,
    side,
    collateralUsdc,
    leverage,
    size,
    entryPrice,
    markPrice,
    liqPrice: Number.isFinite(liq) && liq > 0 ? liq : -1, // Phoenix reports -1 when there is none
    unrealizedPnl,
    stopPrice: stop ? ticksToUsd(stop.trigger.triggerPriceTicks, m) : null,
    takeProfitPrice: tp ? ticksToUsd(tp.trigger.triggerPriceTicks, m) : null,
    openedAt: record?.openedAt ?? opts.now,
    addedMarginUsdc: record?.addedMarginUsdc ?? 0,
    feesPaid,
    builderFeesPaid: record?.builderFeesPaid ?? 0,
    fundingPaid,
    netPnl: netPnl(unrealizedPnl, feesPaid, fundingPaid),
    slippageUsdc: record?.slippageUsdc ?? 0,
    partsClosed: record?.partsClosed,
    tradeId: record?.tradeId,
  };
}

/** One row of Phoenix's /trades-history (only the fields the game reads). Newest first. */
/** The isolated account of each farm. High numbers: Phoenix's own site takes the low ones. */
export const FARM_ACCOUNT: Record<FarmId, number> = { gold: 91, lumber: 92, meat: 93 };
/** Holds the coins that are free to trade, and trades from before farms had their own accounts. */
export const SHARED_ACCOUNT = 0;

export interface FillInput {
  marketSymbol: string;
  subaccountIndex?: number;
  instructionType: string;
  tradeType: string;
  baseLotsBefore: string;
  baseLotsAfter: string;
  price: string;
  realizedPnl: string;
  fees: string;
  /** Whether this fill rested (maker) or took (taker), when Phoenix says. */
  liquidity?: string;
}

/** What a receipt says about a live fill's toll: the rate actually charged, and maker or taker as Phoenix reports. */
export function liquidityOf(row: Pick<FillInput, "liquidity"> | null, exchangeFeeUsdc: number, notionalUsdc: number, fallbackRate: number) {
  return {
    liquidity: row?.liquidity === "maker" ? ("maker" as const) : ("taker" as const),
    feeRate: notionalUsdc > 0 && Number.isFinite(exchangeFeeUsdc) ? exchangeFeeUsdc / notionalUsdc : fallbackRate,
  };
}

/**
 * How did the last trade on this good end, according to Phoenix's own fills?
 * Finds the newest fill that took the position to zero, walks back to the fill that opened it,
 * and returns the reason plus realized PnL net of every fee on the way. null if not in the history yet.
 */
export function closeFromFills(
  fills: readonly FillInput[],
  p: Pick<Position, "good" | "stopPrice" | "takeProfitPrice">,
): { reason: CloseReason; realizedPnl: number; exitPrice: number; pricePnl: number; fees: number; closeFee: number } | null {
  const mine = fills.filter((f) => f.marketSymbol === p.good);
  const closeAt = mine.findIndex((f) => Number(f.baseLotsAfter) === 0 && Number(f.baseLotsBefore) !== 0);
  if (closeAt < 0) return null;
  const close = mine[closeAt];
  let pnl = 0, price = 0, fees = 0;
  for (let i = closeAt; i < mine.length; i++) {
    const f = mine[i];
    pnl += Number(f.realizedPnl) - Number(f.fees);
    price += Number(f.realizedPnl);
    fees += Number(f.fees);
    if (Number(f.baseLotsBefore) === 0) break; // the opening fill
  }
  const exitPrice = Number(close.price);
  let reason: CloseReason = "manual";
  if (/liquidat|adl/i.test(close.tradeType) || /liquidat/i.test(close.instructionType)) reason = "liquidated";
  else if (/conditional/i.test(close.instructionType)) {
    const dist = (x: number | null) => (x == null ? Infinity : Math.abs(exitPrice - x));
    reason = dist(p.takeProfitPrice) <= dist(p.stopPrice) ? "bell" : "stopLoss";
  }
  const r6 = (x: number) => Math.round(x * 1e6) / 1e6 + 0;
  return { reason, realizedPnl: r6(pnl), exitPrice, pricePnl: r6(price), fees: r6(fees), closeFee: r6(Number(close.fees)) };
}

/**
 * Fallback when the fill history has not caught up: name the ending from the last mark.
 * A bell or stop loss the mark reached (within 0.5%) wins. It is only a liquidation if the mark actually
 * reached the liquidation price (within 1%); anything else was closed somewhere else (another tab, Phoenix's site).
 */
export function inferCloseReason(p: Position, lastMark: number): CloseReason {
  const near = (target: number, tol: number) => Math.abs(lastMark / target - 1) <= tol;
  const long = p.side === "long";
  if (p.takeProfitPrice != null && (long ? lastMark >= p.takeProfitPrice : lastMark <= p.takeProfitPrice)) return "bell";
  if (p.stopPrice != null && (long ? lastMark <= p.stopPrice : lastMark >= p.stopPrice)) return "stopLoss";
  if (p.takeProfitPrice != null && near(p.takeProfitPrice, 0.005)) return "bell";
  if (p.stopPrice != null && near(p.stopPrice, 0.005)) return "stopLoss";
  if (p.liqPrice > 0 && ((long ? lastMark <= p.liqPrice : lastMark >= p.liqPrice) || near(p.liqPrice, 0.01))) return "liquidated";
  return "manual";
}

/** One plain message per failure the player can actually hit. */
export function friendlyError(e: unknown): string {
  const err = e as { name?: string; message?: string; logs?: unknown; context?: unknown };
  const text = [err?.name, err?.message, JSON.stringify(err?.logs ?? ""), JSON.stringify(err?.context ?? "")].join(" ");
  if (/User rejected|rejected the request|WalletSignTransactionError|declined|denied/i.test(text))
    return "You cancelled in your wallet. Nothing was sent.";
  if (/insufficient funds for fee|insufficient lamports|no record of a prior credit|InsufficientFundsForFee/i.test(text))
    return "Your wallet needs a little SOL for network fees (about 0.02 SOL).";
  if (/insufficient funds|0x1\b.*Tokenkeg|TokenInsufficientFunds/i.test(text)) return "Not enough USDC in your wallet for that.";
  if (/0x5004|exceeds withdrawable|withdrawable/i.test(text)) return "That is more than you can take home right now.";
  if (/Not confirmed after|timed? ?out|Failed to fetch|NetworkError|ECONN|fetch failed/i.test(text))
    return "The network did not answer in time. Your coins are safe; check again in a moment.";
  if (/0x5001\b|20481|MarginInsufficient/i.test(text)) return "That is too much for those coins on this market. Send a smaller crew, or load more coins.";
  if (/blockhash not found|block height exceeded/i.test(text)) return "The transaction expired before it landed. Please try again.";
  const short = (err?.message ?? String(e)).split("\n")[0].slice(0, 160);
  return `Phoenix did not accept that: ${short}`;
}

/** The fill that took the position from one size to another. Despite their names, Phoenix's lots fields here are in units of the good. */
export function resizeFill(fills: readonly FillInput[], good: Good, before: number, after: number): FillInput | null {
  const same = (x: string, y: number) => Math.abs(Math.abs(Number(x)) - y) < 1e-9;
  return fills.find((f) => f.marketSymbol === good && same(f.baseLotsBefore, before) && same(f.baseLotsAfter, after)) ?? null;
}

/** The fill that opened the position on this good: the newest fill that started from zero. */
export function openingFill(fills: readonly FillInput[], good: Good): FillInput | null {
  return fills.find((f) => f.marketSymbol === good && Number(f.baseLotsBefore) === 0 && Number(f.baseLotsAfter) !== 0) ?? null;
}
