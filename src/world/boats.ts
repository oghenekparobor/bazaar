// Pure maths for the World: raw Phoenix accounts in, one row per open position out.
import { calculateLiquidationPriceUsd } from "@ellipsis-labs/rise";
import { crewOf } from "@/engine/math";
import type { AssetClass } from "@/engine/types";
import { accountDanger } from "./danger";
import type { WorldBoat } from "./types";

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

/** Which markets are drawn, and of what kind each is. A market missing here (or of a kind the game does not draw) is left out. */
export type WatchedMarkets = Map<string, AssetClass>;

export function buildBoats(accounts: RawAccount[], markets: MarketInfo[], marks: Record<string, number>, watched: WatchedMarkets, readAt: number): WorldBoat[] {
  const byId = new Map(markets.map((m) => [m.assetId, m]));
  const out: WorldBoat[] = [];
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
      const symbol = r.m.symbol, assetClass = watched.get(symbol);
      if (!assetClass || r.notional < MIN_NOTIONAL) continue;
      const side = r.size > 0 ? "long" : "short";
      const liqPrice = calculateLiquidationPriceUsd({
        positionSize: r.size, entryPriceUsd: r.entry, leverage: r.lev, maintenanceMarginBps: r.m.riskFactors.maintenanceBps,
        upnlRiskFactorBps: r.m.riskFactors.upnlBps, collateralUsd: a.collateralUsd,
        otherAssetUnrealizedPnlUsd: pnl - r.pnl, otherAssetMaintenanceMarginUsd: maint - r.maint,
      });
      const leverage = equity > 0 ? gross / equity : r.lev;
      out.push({
        id: `${a.key}-${symbol}`, authority: a.authority, symbol, assetClass, side, size: Math.abs(r.size), entryPrice: r.entry, markPrice: r.mark, liqPrice,
        notionalUsdc: r.notional, leverage, workers: crewOf(leverage, r.m.leverageTiers[0]?.maxLeverage),
        danger: accountDanger(side, r.entry, r.mark, liqPrice, equity > 0 ? maint / equity : 1),
        pnlUsdc: r.pnl, pnlPct: r.pnl / (Math.abs(r.size) * r.entry), hasStop: null, openedAt: a.activeAt, readAt,
      });
    }
  }
  return out;
}
