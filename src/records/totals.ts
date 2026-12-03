// Figures over closed trades, and the CSV writer.
import type { TradeRow } from "./types";

export interface Totals {
  net: number;
  trades: number;
  wins: number;
  average: number;
  best: TradeRow | null;
  worst: TradeRow | null;
  fees: number;
  funding: number;
  /** Over the trades where it is known. null: not known for any. */
  slippage: number | null;
  /** Share of trades with a stop loss set, over the trades where it is known. null: not known for any. */
  guarded: number | null;
  liquidations: number;
  /** Longest run of trades without a liquidation. */
  safeStreak: number;
}

export function totalsOf(rows: readonly TradeRow[]): Totals {
  const sum = (f: (t: TradeRow) => number) => rows.reduce((s, t) => s + f(t), 0);
  const known = rows.filter((t) => t.guarded != null), by = [...rows].sort((a, b) => b.netResultUsdc - a.netResultUsdc);
  let run = 0, safeStreak = 0;
  for (const t of [...rows].sort((a, b) => a.closedAt - b.closedAt)) {
    run = t.ending === "liquidated" ? 0 : run + 1;
    safeStreak = Math.max(safeStreak, run);
  }
  const net = sum((t) => t.netResultUsdc);
  return {
    net,
    trades: rows.length,
    wins: rows.filter((t) => t.netResultUsdc > 0).length,
    average: rows.length ? net / rows.length : 0,
    best: by[0] ?? null,
    worst: by.at(-1) ?? null,
    fees: sum((t) => t.feesUsdc),
    funding: sum((t) => t.fundingUsdc),
    slippage: rows.some((t) => t.slippageUsdc != null) ? sum((t) => t.slippageUsdc ?? 0) : null,
    guarded: known.length ? known.filter((t) => t.guarded).length / known.length : null,
    liquidations: rows.filter((t) => t.ending === "liquidated").length,
    safeStreak,
  };
}

/** A cell that starts like a formula gets a quote mark in front, so a spreadsheet reads it as text. Plain numbers stay numbers. */
export function toCsv(head: readonly string[], rows: readonly (readonly (string | number)[])[]): string {
  const cell = (v: string | number) => {
    const s = String(v), safe = /^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return [head, ...rows].map((r) => r.map(cell).join(",")).join("\n");
}
