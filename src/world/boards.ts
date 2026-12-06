// Leaderboards (expansion spec "Leaderboards", correction "Longest safe streak"): the traders seen at sea, last 7 days.
// Pure, tested. Not ranked: leverage, trade count or volume. Paper trades are never here.

export const BOARD_DAYS = 7;
export const BOARD_ROWS = 8;

export interface BoardTrade {
  pnlUsdc: number;
  /** Money the trade put to work: entry size × entry price. */
  costUsdc: number;
  liquidated: boolean;
  closedAt: number;
}
export interface BoardRow {
  authority: string;
  figure: number;
  lost: number;
}
export interface Boards {
  richest: BoardRow[];
  bestReturn: BoardRow[];
  safeStreak: BoardRow[];
  traders: number;
  readAt: number;
}

/** The three boards from each trader's closed trades (newest first or any order). */
export function boardsOf(trades: Map<string, BoardTrade[]>, now: number): Boards {
  const since = now - BOARD_DAYS * 86_400_000;
  const richest: BoardRow[] = [], bestReturn: BoardRow[] = [], safeStreak: BoardRow[] = [];
  for (const [authority, all] of trades) {
    const week = all.filter((t) => t.closedAt >= since).sort((a, b) => a.closedAt - b.closedAt);
    if (!week.length) continue;
    const pnl = week.reduce((s, t) => s + t.pnlUsdc, 0), lost = week.filter((t) => t.liquidated).length;
    if (week.length >= 3) richest.push({ authority, figure: pnl, lost });
    const avgCost = week.reduce((s, t) => s + t.costUsdc, 0) / week.length;
    if (week.length >= 5 && avgCost >= 100) bestReturn.push({ authority, figure: pnl / avgCost, lost });
    if (week.length >= 10) {
      let run = 0, best = 0;
      for (const t of week) {
        run = t.liquidated ? 0 : run + 1;
        best = Math.max(best, run);
      }
      safeStreak.push({ authority, figure: best, lost });
    }
  }
  const top = (rows: BoardRow[]) => rows.sort((a, b) => b.figure - a.figure || a.lost - b.lost).slice(0, BOARD_ROWS);
  return { richest: top(richest), bestReturn: top(bestReturn), safeStreak: top(safeStreak), traders: trades.size, readAt: now };
}
