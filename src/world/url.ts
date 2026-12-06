import type { WorldQuery } from "./types";

/** One address per query, so every player shares the cached copy. */
export function pageUrl(q: WorldQuery): string {
  const p = new URLSearchParams({ sort: q.sort, offset: String(q.offset ?? 0) });
  if (q.assetClass) p.set("class", q.assetClass);
  if (q.symbol) p.set("symbol", q.symbol);
  if (q.side) p.set("side", q.side);
  return `/api/world?${p}`;
}
