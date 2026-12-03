// The player's trading record (SPEC-TOWNHALL-PRIVY.md). Trading words only: the Town hall puts the pictures on.
// Money is USDC. Costs are positive when paid. null means "not known": never a guess.
import type { Good, Side } from "@/engine/types";

/** exchange: closed by Phoenix itself (the market settled, or auto-deleveraging). */
export type Ending = "packedUp" | "takeProfit" | "stopLoss" | "liquidated" | "exchange";
export type Book = "paper" | "live";

export interface FillRow {
  at: number;
  kind: "open" | "increase" | "partClose" | "close" | "liquidation";
  price: number;
  size: number;
  feeUsdc: number;
  slippageUsdc: number | null;
  signature: string | null;
}

export interface TradeRow {
  id: string;
  /** SOL, BTC or ETH, or another Phoenix market when the trade was made outside the game. */
  market: string;
  side: Side;
  openedAt: number;
  closedAt: number;
  leverageAtOpen: number | null;
  /** Collateral at open plus added margin. */
  stakeUsdc: number | null;
  entryPrice: number;
  exitPrice: number;
  size: number;
  priceResultUsdc: number;
  feesUsdc: number;
  fundingUsdc: number;
  /** Already inside the price result. */
  slippageUsdc: number | null;
  netResultUsdc: number;
  ending: Ending;
  /** A stop loss was set when it ended. */
  guarded: boolean | null;
  copiedFrom: string | null;
  madeOutsideGame: boolean;
  /** Part of a figure was computed here, not reported by the exchange. */
  isEstimate: boolean;
  /** Paper keeps the fills with the trade; Live reads them when the row is opened. */
  fills?: FillRow[];
  cursor?: string | null;
}

export interface OrderRow {
  id: string;
  at: number;
  market: string;
  /** trigger: a stop loss or take profit that Phoenix does not tell apart. */
  kind: "market" | "limit" | "stopLoss" | "takeProfit" | "trigger" | "liquidation";
  buy: boolean;
  price: number;
  size: number;
  /** Share filled, 0 to 1. */
  filled: number;
  state: "open" | "filled" | "partly" | "cancelled";
}

export interface CostRow {
  id: string;
  at: number;
  market: string;
  kind: "fee" | "funding" | "slippage";
  usdc: number;
}

export interface CoinRow {
  id: string;
  at: number;
  kind: "deposit" | "withdrawal" | "margin" | "liquidation" | "transfer" | "swap";
  usdc: number;
  balanceUsdc: number | null;
}

export interface Page<T> {
  rows: T[];
  /** Ask for the next (older) page with this. null: there is no more. */
  next: string | null;
  /** Set when older rows exist but are not listed: the list is complete from here on. */
  since?: number;
}

export interface Costs extends Page<CostRow> {
  /** Result from price alone, one row per closing fill. */
  priceResults: { at: number; market: string; usdc: number }[];
}

/** Read-only. One implementation reads Phoenix, one reads this device; the Town hall cannot tell them apart. */
export interface Records {
  trades(cursor?: string): Promise<Page<TradeRow>>;
  fills(trade: TradeRow): Promise<FillRow[]>;
  orders(cursor?: string): Promise<Page<OrderRow>>;
  costs(): Promise<Costs>;
  coins(cursor?: string): Promise<Page<CoinRow>>;
}

export const isGood = (m: string): m is Good => m === "SOL" || m === "BTC" || m === "ETH";
