// Pure maths for the World: raw Phoenix accounts in, plots out.
import { calculateLiquidationPriceUsd } from "@ellipsis-labs/rise";
import { GOODS, type Good } from "@/engine/types";
import { accountDanger } from "./danger";
import { PAGE_SIZE, type WorldPage, type WorldPlot, type WorldQuery } from "./types";

export interface MarketInfo {
  symbol: string;
  assetId: number;
  baseLotsDecimals: number;
  leverageTiers: { maxLeverage: number; maxSizeBaseLots: number }[];
  riskFactors: { maintenanceBps: number; upnlBps: number };
}
export interface RawAccount {
  key: string; // trader account
  authority: string;
  collateralUsd: number; // quote collateral plus discounted spot collateral
  activeAt: number | null;
  positions: { assetId: number; lots: number; quoteUsd: number }[];
}

/** Positions smaller than this are dust: not drawn. */
export const MIN_NOTIONAL = 10;

export function buildPlots(accounts: RawAccount[], markets: MarketInfo[], marks: Record<string, number>, readAt: number): WorldPlot[] {
  const byId = new Map(markets.map((m) => [m.assetId, m]));
  const out: WorldPlot[] = [];
  for (const a of accounts) {
    const rows = a.positions.flatMap((p) => {
      const m = byId.get(p.assetId), mark = m && marks[m.symbol];
      if (!m || !mark || !p.lots) return [];
      const size = p.lots / 10 ** m.baseLotsDecimals;
      const entry = Math.abs(p.quoteUsd / size);
      const notional = Math.abs(size) * mark;
      const tier = m.leverageTiers.find((t) => Math.abs(p.lots) <= t.maxSizeBaseLots) ?? m.leverageTiers[m.leverageTiers.length - 1];
      const pnl = size * mark + p.quoteUsd;
      return [{ m, mark, size, entry, notional, pnl, lev: tier.maxLeverage, maint: (notional / tier.maxLeverage) * (m.riskFactors.maintenanceBps / 10_000) }];
    });
    const pnl = rows.reduce((s, r) => s + r.pnl, 0), maint = rows.reduce((s, r) => s + r.maint, 0), gross = rows.reduce((s, r) => s + r.notional, 0);
    const equity = a.collateralUsd + pnl;
    for (const r of rows) {
      const good = r.m.symbol as Good;
      if (!GOODS.includes(good) || r.notional < MIN_NOTIONAL) continue;
      const side = r.size > 0 ? "long" : "short";
      const liqPrice = calculateLiquidationPriceUsd({
        positionSize: r.size, entryPriceUsd: r.entry, leverage: r.lev, maintenanceMarginBps: r.m.riskFactors.maintenanceBps,
        upnlRiskFactorBps: r.m.riskFactors.upnlBps, collateralUsd: a.collateralUsd,
        otherAssetUnrealizedPnlUsd: pnl - r.pnl, otherAssetMaintenanceMarginUsd: maint - r.maint,
      });
      out.push({
        id: `${a.key}-${good}`, authority: a.authority, good, side, size: Math.abs(r.size), entryPrice: r.entry, markPrice: r.mark, liqPrice,
        notionalUsdc: r.notional, leverage: equity > 0 ? gross / equity : r.lev,
        danger: accountDanger(side, r.entry, r.mark, liqPrice, equity > 0 ? maint / equity : 1),
        pnlUsdc: r.pnl, pnlPct: r.pnl / (Math.abs(r.size) * r.entry), activeAt: a.activeAt, readAt,
      });
    }
  }
  return out;
}

const ORDER: Record<WorldQuery["sort"], (a: WorldPlot, b: WorldPlot) => number> = {
  biggest: (a, b) => b.notionalUsdc - a.notionalUsdc,
  bestRun: (a, b) => b.pnlPct - a.pnlPct,
  newest: (a, b) => (b.activeAt ?? 0) - (a.activeAt ?? 0),
};

export function pageOf(all: WorldPlot[], q: WorldQuery, readAt: number): WorldPage {
  const list = all.filter((p) => (!q.goods?.length || q.goods.includes(p.good)) && (!q.side || p.side === q.side)).sort(ORDER[q.sort]);
  const from = Math.max(0, q.offset ?? 0), end = from + PAGE_SIZE;
  return { plots: list.slice(from, end), total: list.length, nextOffset: end < list.length ? end : null, readAt };
}
