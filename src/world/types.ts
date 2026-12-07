// The World (SPEC-EXPANSION.md, as the open sea in SPEC-UPDATE-3.md): real traders' open positions on Phoenix.
// Read-only: this module never imports an engine and never signs anything. Copying only prefills the trip panel.
// Neutral trading words only: the sea words (boat, kraken, wreck) live in game/ and ui/.
import type { AssetClass, Side } from "@/engine/types";

/** One open position of one trader. Drawn at sea as one boat. */
export interface WorldBoat {
  /** Stable key: one trader account and one market. */
  id: string;
  authority: string; // trader wallet
  symbol: string;
  assetClass: AssetClass;
  side: Side;
  size: number;
  entryPrice: number;
  markPrice: number;
  /** null when no price of this market alone can liquidate the account. */
  liqPrice: number | null;
  notionalUsdc: number;
  leverage: number; // everything the account holds against its equity
  /** 1, 2 or 3, from the leverage against this market's own maximum (Update 1). */
  workers: 1 | 2 | 3;
  danger: number; // 0 to 1, same formula as the player's own trades
  pnlUsdc: number;
  pnlPct: number; // price result since entry, as a fraction
  /** null: the feed does not read conditional orders. Known once the trader is opened in the panel. */
  hasStop: boolean | null;
  /** When the account last changed on chain. null when Phoenix does not record it (active traders). */
  openedAt: number | null;
  readAt: number;
}

export type WorldSort = "biggest" | "bestRun" | "newest";
export const WORLD_SORTS: readonly WorldSort[] = ["biggest", "bestRun", "newest"];
export const PAGE_SIZE = 24;
/** Older readings are drawn faded. */
export const STALE_MS = 5 * 60_000;
/** Trades younger than this are left out, to keep bots from crowding the water. Only when the opening time is known. */
export const MIN_AGE_MS = 5 * 60_000;

export interface WorldQuery {
  sort: WorldSort;
  assetClass?: AssetClass;
  symbol?: string;
  side?: Side;
  offset?: number;
}
export interface WorldPage {
  boats: WorldBoat[];
  total: number;
  nextOffset: number | null;
  readAt: number;
}

/** How a position left the feed. Only "liquidated" may ever be drawn as a wreck. */
export type BoatExit = "liquidated" | "closed" | "unknown";

export interface ClosedTrade {
  symbol: string;
  side: Side;
  pnlUsdc: number;
  pnlPct: number | null;
  liquidated: boolean;
  closedAt: number;
}
export interface OpenTrade {
  id: string;
  symbol: string;
  side: Side;
  size: number;
  entryPrice: number;
  notionalUsdc: number;
  markPrice: number;
  liqPrice: number | null;
  pnlUsdc: number;
  pnlPct: number;
  danger: number;
  leverage: number;
  stopPrice: number | null;
  takeProfitPrice: number | null;
  openedAt: number | null;
}
export interface TraderView {
  positions: OpenTrade[];
  last10: ClosedTrade[];
  pnl30dUsdc: number;
  /** false when the trader closed more than one page of trades in 30 days, so the total covers only the latest. */
  pnl30dComplete: boolean;
  /** Among the latest closed trades. */
  liquidations: number;
}

// ---------- Whales (SPEC-UPDATE-4.md Part A) ----------

export type WhaleTier = 1 | 2 | 3;

/** One very large order on one market: fills sharing a transaction, added together. */
export interface WhaleSighting {
  id: string; // transaction signature
  symbol: string;
  notionalUsdc: number;
  avgPrice: number; // size-weighted
  side: "buy" | "sell" | null; // the taker's side; null when the fill data has none
  tier: WhaleTier;
  thresholdUsdc: number; // the threshold in force when it was seen
  authority: string | null; // trader wallet, when resolved
  at: number; // time of the trade
  readAt: number;
}

// ---------- Weather at sea ----------

/** A market's wind: its last 5 minutes of movement against its own normal 5 minutes. */
export type WindLevel = "calm" | "breeze" | "strong" | "gale";

export interface MarketWeather {
  symbol: string;
  /** Range of the last 5 minutes over the market's typical 5-minute range. 1 = normal. */
  windRatio: number;
  /** The last 5 minutes' high-low range as a fraction of the price: how far a normal gust reaches right now. */
  range5m: number;
  wind: WindLevel;
  /** A violent move in the last minute, as a signed fraction (-0.009 = down 0.9%). null when none. */
  squall: number | null;
  readAt: number;
}
