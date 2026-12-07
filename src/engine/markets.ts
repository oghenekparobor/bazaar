// Phoenix's live market list, read into what the game needs (SPEC-UPDATE-1.md).

import type { AssetClass, MarketInfo } from "./types";

/** The fields used from one row of /v1/view/exchange/markets. */
export interface ListedMarket {
  symbol: string;
  marketStatus?: string;
  metadata?: { name?: string | null; assetClass?: string | null; classifications?: string[]; earningsDatesV2?: { date: string; time?: string | null }[]; calendar?: { nextMarketTransitionUtc?: string | null } | null };
  /** Present on every market that follows an outside market. */
  commodityMetadata?: { isAfterHours?: boolean } | null;
  leverageTiers?: { maxLeverage?: number }[];
  takerFee?: number;
  makerFee?: number;
}

const FULL_NAME: Record<string, string> = { SPY: "S&P 500 fund", QQQ: "Nasdaq 100 fund", TLT: "US Treasury bond fund", EURUSD: "Euro / US dollar", GBPUSD: "Pound / US dollar", USDJPY: "US dollar / yen" };

export function assetClassOf(m: ListedMarket): AssetClass | null {
  const tags = m.metadata?.classifications ?? [], c = m.metadata?.assetClass;
  if (tags.some((t) => /pre.?ipo/i.test(t)) || (c && /pre.?ipo/i.test(c))) return null; // their own pricing rules: left out
  if (tags.includes("fx")) return "fx";
  if (tags.includes("etf")) return "etf";
  return c === "crypto" ? "crypto" : c === "equities" ? "equity" : c === "commodities" ? "commodity" : null;
}

/** null when the market cannot be traded, or is of a kind the game does not draw. */
export function marketInfo(m: ListedMarket, stats?: { mark_price?: number; prev_day_mark_price?: number }): MarketInfo | null {
  const assetClass = assetClassOf(m), maxLeverage = m.leverageTiers?.[0]?.maxLeverage;
  if (!assetClass || m.marketStatus !== "active" || !(maxLeverage && maxLeverage > 0)) return null;
  const hasHours = !!m.commodityMetadata, isOpen = !m.commodityMetadata?.isAfterHours;
  const next = Date.parse(m.metadata?.calendar?.nextMarketTransitionUtc ?? ""), mark = stats?.mark_price, day = stats?.prev_day_mark_price;
  return {
    symbol: m.symbol,
    name: FULL_NAME[m.symbol] ?? m.metadata?.name ?? m.symbol,
    assetClass,
    maxLeverage,
    takerFeeRate: m.takerFee ?? 0,
    makerFeeRate: m.makerFee ?? 0,
    hasHours,
    isOpen,
    nextChangeAt: hasHours && Number.isFinite(next) ? next : null,
    closedBoundPct: hasHours ? 1 / maxLeverage : null,
    mark: mark && mark > 0 ? mark : null,
    dayChange: mark && day ? mark / day - 1 : null,
    earnings: (m.metadata?.earningsDatesV2 ?? []).flatMap((e) => {
      // Phoenix gives a New York date and "bmo" (before the market opens) or "amc" (after it closes).
      const hour = e.time === "bmo" ? "before" : e.time === "amc" ? "after" : null, at = Date.parse(`${e.date}T${hour === "before" ? 13 : hour === "after" ? 21 : 17}:00:00Z`);
      return Number.isFinite(at) ? [{ at, hour } as const] : [];
    }),
  };
}

/** Whether a market is open now, and when that changes (null: never, or not known). Crypto never closes. */
export function hoursOf(m: MarketInfo | undefined, now: number): { open: boolean; next: number | null } {
  if (!m?.hasHours) return { open: true, next: null };
  const passed = m.nextChangeAt != null && now >= m.nextChangeAt; // the list is up to ten minutes old
  return { open: m.isOpen !== passed, next: passed ? null : m.nextChangeAt };
}
