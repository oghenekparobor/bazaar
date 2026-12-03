// Browser side of the World: map pages from /api/world, one trader straight from Phoenix's public API. Reads only.
import { accountDanger } from "./danger";
import type { ClosedTrade, OpenTrade, TraderView, WorldPage, WorldPlot, WorldQuery } from "./types";
import { GOODS, type Good, type Side } from "@/engine/types";

const API = (process.env.NEXT_PUBLIC_PHOENIX_API_URL || "https://perp-api.phoenix.trade").replace(/\/$/, "");

/** Phoenix refuses bursts (429): wait and ask again, twice at most. */
async function get<T>(url: string): Promise<T> {
  for (let i = 1; ; i++) {
    const res = await fetch(url);
    if (res.ok) return (await res.json()) as T;
    if (res.status !== 429 || i > 2) throw new Error(`Could not read that right now (HTTP ${res.status}).`);
    await new Promise((r) => setTimeout(r, i * 1000));
  }
}

export function getPage(q: WorldQuery): Promise<WorldPage> {
  const p = new URLSearchParams({ sort: q.sort, offset: String(q.offset ?? 0) });
  if (q.goods?.length) p.set("goods", q.goods.join(","));
  if (q.side) p.set("side", q.side);
  return get(`/api/world?${p}`);
}

/** Every open plot of these traders (favourites, a copied trader). */
export const getTraderPlots = async (authorities: string[]): Promise<WorldPlot[]> => (await get<WorldPage>(`/api/world?traders=${authorities.join(",")}`)).plots;

interface Amount {
  ui: string;
}
interface Trigger {
  status: string;
  trigger: { triggerPriceTicks: string };
}
interface StateJson {
  snapshot: {
    subaccounts: {
      subaccountIndex: number;
      positions?: {
        symbol: string;
        entryPriceUsd: string;
        entryPriceTicks: string;
        basePositionLots: string;
        conditionalStopLossTriggers?: Trigger[];
        conditionalTakeProfitTriggers?: Trigger[];
      }[];
      margin?: {
        effectiveCollateral: Amount;
        maintenanceMargin: Amount;
        positions: Record<string, { positionValue: Amount; liquidationPrice?: Amount | null }>;
      };
    }[];
  };
}
interface SummaryJson {
  subaccountIndex: number;
  marketSymbol: string;
  side: Side;
  openedAt: string;
  closedAt: string | null;
  closeReason: string | null;
  entrySize: string;
  exitSize: string;
  avgEntryPrice: string;
  realizedPnl: string;
  netPnl: string;
}

const isGood = (s: string): s is Good => GOODS.includes(s as Good);

/** Live positions, with Phoenix's own burn-down price. */
export async function getOpenTrades(authority: string): Promise<OpenTrade[]> {
  const [state, open] = await Promise.all([
    get<StateJson>(`${API}/v1/trader/state/${authority}`),
    get<{ data: SummaryJson[] }>(`${API}/v1/users/${authority}/positions?traderPdaIndex=0&status=open&limit=50`).catch(() => ({ data: [] })),
  ]);
  return state.snapshot.subaccounts.flatMap((s) => {
    const rows = s.positions ?? [], gross = Object.values(s.margin?.positions ?? {}).reduce((n, m) => n + Number(m.positionValue.ui), 0);
    const equity = Number(s.margin?.effectiveCollateral.ui ?? 0), maint = Number(s.margin?.maintenanceMargin.ui ?? 0);
    return rows.flatMap((p) => {
      const lots = Number(p.basePositionLots), m = s.margin?.positions[p.symbol], mine = open.data.find((o) => o.subaccountIndex === s.subaccountIndex && o.marketSymbol === p.symbol);
      if (!lots || !m || !mine || !isGood(p.symbol)) return [];
      const side: Side = lots > 0 ? "long" : "short", size = Number(mine.entrySize) - Number(mine.exitSize), notional = Number(m.positionValue.ui), entry = Number(p.entryPriceUsd);
      if (!(size > 0) || !(notional > 0) || !(entry > 0)) return [];
      const mark = notional / size, liq = Number(m.liquidationPrice?.ui ?? 0), usdPerTick = entry / Number(p.entryPriceTicks);
      const line = (t?: Trigger[]) => {
        const on = t?.find((x) => x.status === "active");
        return on ? Number(on.trigger.triggerPriceTicks) * usdPerTick : null;
      };
      const pnlPct = (side === "long" ? 1 : -1) * (mark / entry - 1), liqPrice = liq > 0 ? liq : null;
      return [{
        id: `${s.subaccountIndex}-${p.symbol}`, good: p.symbol, side, size, entryPrice: entry, notionalUsdc: notional, markPrice: mark, liqPrice, pnlPct, pnlUsdc: pnlPct * size * entry,
        danger: accountDanger(side, entry, mark, liqPrice, equity > 0 ? maint / equity : 1), leverage: equity > 0 ? gross / equity : 1,
        stopPrice: line(p.conditionalStopLossTriggers), takeProfitPrice: line(p.conditionalTakeProfitTriggers), openedAt: Date.parse(mine.openedAt) || null,
      }];
    });
  });
}

/** Latest closed trades, newest first (at most 50). */
export async function getClosedTrades(authority: string): Promise<ClosedTrade[]> {
  const { data } = await get<{ data: SummaryJson[] }>(`${API}/v1/users/${authority}/positions?traderPdaIndex=0&status=closed&limit=50`);
  return data
    .filter((d) => d.closedAt)
    .map((d) => {
      const cost = Number(d.exitSize) * Number(d.avgEntryPrice);
      return { symbol: d.marketSymbol, side: d.side, pnlUsdc: Number(d.netPnl), pnlPct: cost > 0 ? Number(d.realizedPnl) / cost : null, liquidated: d.closeReason === "liquidated", closedAt: Date.parse(d.closedAt!) };
    });
}

export function recordOf(closed: ClosedTrade[], now: number): Pick<TraderView, "last10" | "pnl30dUsdc" | "pnl30dComplete" | "liquidations"> {
  const month = closed.filter((c) => now - c.closedAt <= 30 * 86_400_000);
  return { last10: closed.slice(0, 10), pnl30dUsdc: month.reduce((s, c) => s + c.pnlUsdc, 0), pnl30dComplete: month.length < 50, liquidations: closed.filter((c) => c.liquidated).length };
}
