import type { WorldQuery } from "./types";

export function pageUrl(q: WorldQuery): string {
  const p = new URLSearchParams({ sort: q.sort, offset: String(q.offset ?? 0) });
  if (q.goods?.length) p.set("goods", [...q.goods].sort().join(",")); // one order, so every player shares the cached copy
  if (q.side) p.set("side", q.side);
  return `/api/world?${p}`;
}
