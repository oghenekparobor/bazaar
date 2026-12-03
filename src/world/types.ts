// The World (SPEC-EXPANSION.md): real traders' open positions on Phoenix. Read-only: this module never imports
// an engine and never signs anything. Copying only prefills the trip panel.
import type { Good, Side } from "@/engine/types";

export interface WorldPlot {
  /** Stable key: one trader account and one market. */
  id: string;
  authority: string; // trader wallet
  good: Good;
  side: Side;
  size: number;
  entryPrice: number;
  markPrice: number;
  /** null when no price of this market alone can liquidate the account. */
  liqPrice: number | null;
  notionalUsdc: number;
  leverage: number; // everything the account holds against its equity
  danger: number; // 0 to 1
  pnlUsdc: number;
  pnlPct: number; // price result since entry, as a fraction
  /** When the account last changed on chain. null when Phoenix does not record it. */
  activeAt: number | null;
  readAt: number;
}

export type WorldSort = "biggest" | "bestRun" | "newest";
export const WORLD_SORTS: readonly WorldSort[] = ["biggest", "bestRun", "newest"];
export const PAGE_SIZE = 24;
/** Older readings are drawn faded. */
export const STALE_MS = 5 * 60_000;

export interface WorldQuery {
  goods?: Good[];
  side?: Side;
  sort: WorldSort;
  offset?: number;
}
export interface WorldPage {
  plots: WorldPlot[];
  total: number;
  nextOffset: number | null;
  readAt: number;
}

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
  good: Good;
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
