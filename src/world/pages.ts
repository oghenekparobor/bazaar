// Sorting, filtering and paging the sea. Pure, and safe in the browser (the sample sea pages itself with it).
import { MIN_AGE_MS, PAGE_SIZE, type WorldBoat, type WorldPage, type WorldQuery } from "./types";

// Never by leverage or by risk (SPEC-UPDATE-3.md). Ties fall back to the id, so a page boundary never shuffles.
const ORDER: Record<WorldQuery["sort"], (a: WorldBoat, b: WorldBoat) => number> = {
  biggest: (a, b) => b.notionalUsdc - a.notionalUsdc,
  bestRun: (a, b) => b.pnlPct - a.pnlPct,
  newest: (a, b) => (b.openedAt ?? 0) - (a.openedAt ?? 0),
};

/** Trades opened in the last 5 minutes are hidden, when their opening time is known. */
const settled = (b: WorldBoat) => b.openedAt == null || b.readAt - b.openedAt >= MIN_AGE_MS;

export function pageOf(all: WorldBoat[], q: WorldQuery, readAt: number): WorldPage {
  const list = all
    .filter((b) => settled(b) && (!q.assetClass || b.assetClass === q.assetClass) && (!q.symbol || b.symbol === q.symbol) && (!q.side || b.side === q.side))
    .sort((a, b) => ORDER[q.sort](a, b) || (a.id < b.id ? -1 : 1));
  const from = Math.max(0, q.offset ?? 0), end = from + PAGE_SIZE;
  return { boats: list.slice(from, end), total: list.length, nextOffset: end < list.length ? end : null, readAt };
}

/** The markets with boats on the sea right now, for the ticker filter. */
export const symbolsOf = (all: WorldBoat[]) => [...new Set(all.filter(settled).map((b) => b.symbol))].sort();
