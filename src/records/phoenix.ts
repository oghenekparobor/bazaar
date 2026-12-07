// Live records, read from Phoenix's public history for a wallet. No database, no signing, nothing is sent.
import { phoenixFetch } from "@/lib/phoenixFetch";
import { findNote, readNotes, type Notes } from "./notes";
import type { CoinRow, CostRow, Costs, Ending, FillRow, OrderRow, Page, Records, TradeRow } from "./types";

type Raw = Record<string, unknown>;
interface RawPage {
  data?: Raw[];
  events?: Raw[];
  nextCursor?: string | null;
  hasMore?: boolean;
}
const n = (v: unknown) => Number(v ?? 0) || 0;
const at = (v: unknown) => Date.parse(String(v));
const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const CACHE_MS = 60_000;
const pages = new Map<string, { at: number; page: Promise<RawPage> }>();

const ENDINGS: Record<string, Ending> = { takeProfit: "takeProfit", stopLoss: "stopLoss", liquidated: "liquidated", adl: "exchange", marketSettled: "exchange" };

export function toTrade(p: Raw, notes: Notes): TradeRow {
  const market = String(p.marketSymbol), side = p.side === "short" ? "short" : "long", openedAt = at(p.openedAt);
  const note = findNote(notes, market, side, openedAt), extra = note?.extraFeesUsdc ?? 0;
  return {
    id: String(p.positionId),
    market,
    side,
    openedAt,
    closedAt: at(p.closedAt),
    leverageAtOpen: note?.leverage ?? null,
    stakeUsdc: note?.stakeUsdc ?? null,
    entryPrice: n(p.avgEntryPrice),
    exitPrice: n(p.avgExitPrice),
    size: n(p.entrySize),
    priceResultUsdc: n(p.realizedPnl),
    feesUsdc: n(p.fees) + extra,
    fundingUsdc: -n(p.fundingPayment) + 0, // Phoenix: negative is paid
    slippageUsdc: note?.slippageUsdc ?? null,
    netResultUsdc: n(p.netPnl) - extra,
    ending: ENDINGS[String(p.closeReason)] ?? "packedUp",
    guarded: p.closeReason === "stopLoss" ? true : (note?.guarded ?? null),
    copiedFrom: note?.copiedFrom ?? null,
    madeOutsideGame: !note && openedAt >= notes.since,
    isEstimate: extra > 0 || p.complete === false,
    cursor: str(p.tradesCursor),
  };
}

const FILL: Record<string, FillRow["kind"]> = { open: "open", increase: "increase", reduce: "partClose", close: "close" };
const spot = (r: Raw) => `${r.slot}-${r.slotIndex}`;

export function toFill(t: Raw, signature: string | null): FillRow {
  return { at: at(t.timestamp), kind: t.tradeType === "liquidation" ? "liquidation" : (FILL[String(t.action)] ?? "open"), price: n(t.price), size: n(t.size), feeUsdc: n(t.fees), slippageUsdc: null, signature, liquidity: t.liquidity === "maker" || t.liquidity === "taker" ? t.liquidity : null };
}

export function toOrder(o: Raw): OrderRow {
  const want = (o.intended ?? {}) as Raw, now = o.currentOrderState as Raw | null, first = o.fillBeforePlacement as Raw | null;
  const done = n(first?.totalBaseQtyFilled) + n(now?.filledBaseQty), size = n(want.baseQty) || done, filled = size ? Math.min(1, done / size) : 0;
  const cancelled = now?.orderStatus === "cancelled" || (!now && o.status !== "filled" && filled < 1);
  return {
    id: String(o.sortKey ?? `${spot(o)}-${o.eventIndex}`),
    at: at(o.createdAt),
    market: String(o.marketSymbol),
    kind: String(o.instructionType).startsWith("Liquidate") ? "liquidation" : o.isStopLoss || o.isConditionalOrder ? "trigger" : o.orderType === "limit" ? "limit" : "market",
    buy: want.side === "buy",
    price: n(o.price),
    size,
    filled,
    state: filled > 0.9999 ? "filled" : cancelled ? (filled > 0 ? "partly" : "cancelled") : filled > 0 ? "partly" : "open",
  };
}

export function toCoin(c: Raw, notes: Notes): CoinRow {
  const usdc = c.symbol === "USDC", when = at(c.timestamp), amount = usdc ? n(c.amount) / 1e6 : n(c.valueUsd), kind = String(c.category) as CoinRow["kind"];
  const margin = kind === "deposit" && notes.margins.some((m) => Math.abs(m.at - when) < 120_000 && Math.abs(m.usdc - amount) < 0.01);
  return { id: `${spot(c)}-${c.eventIndex}`, at: when, kind: margin ? "margin" : kind, usdc: amount, balanceUsdc: usdc ? n(c.balanceAfter) / 1e6 : null };
}

/** Fees from fills and funding from its own history. Each list may stop early: the result is complete from `since` on. */
export function toCosts(fills: RawPage, funding: RawPage, notes: Notes): Costs {
  const f = fills.data ?? [], e = funding.events ?? [];
  const oldest = (rows: Raw[], page: RawPage) => (page.hasMore && rows.length ? at(rows.at(-1)!.timestamp) : 0);
  const since = Math.max(oldest(f, fills), oldest(e, funding));
  const rows: CostRow[] = [
    ...f.filter((t) => n(t.fees)).map((t) => ({ id: `f${spot(t)}-${t.eventIndex}`, at: at(t.timestamp), market: String(t.marketSymbol), kind: "fee" as const, usdc: n(t.fees) })),
    ...e.filter((x) => n(x.fundingPayment)).map((x) => ({ id: `r${x.timestamp}${x.symbol}${x.subaccountIndex}`, at: at(x.timestamp), market: String(x.symbol), kind: "funding" as const, usdc: -n(x.fundingPayment) })),
    ...notes.trades.filter((t) => t.slippageUsdc && t.closedAt).map((t) => ({ id: `s${t.openedAt}`, at: t.closedAt!, market: t.good, kind: "slippage" as const, usdc: t.slippageUsdc! })),
    // The builder fee is paid beside Phoenix's own fee, so its fills do not show it.
    ...notes.trades.filter((t) => t.extraFeesUsdc && t.closedAt).map((t) => ({ id: `b${t.openedAt}`, at: t.closedAt!, market: t.good, kind: "fee" as const, usdc: t.extraFeesUsdc! })),
  ];
  return {
    rows: rows.filter((r) => r.at >= since).sort((a, b) => b.at - a.at),
    next: null,
    since: since || undefined,
    priceResults: f.filter((t) => n(t.realizedPnl) && at(t.timestamp) >= since).map((t) => ({ at: at(t.timestamp), market: String(t.marketSymbol), usdc: n(t.realizedPnl) })),
  };
}

export class PhoenixRecords implements Records {
  private readonly api: string;
  constructor(
    private readonly address: string,
    apiUrl = process.env.NEXT_PUBLIC_PHOENIX_API_URL || "https://perp-api.phoenix.trade",
  ) {
    this.api = apiUrl.replace(/\/$/, "");
  }

  private get(path: string, query: Record<string, string | number | null | undefined>, fresh = false): Promise<RawPage> {
    const q = new URLSearchParams(Object.entries(query).flatMap(([k, v]) => (v == null ? [] : [[k, String(v)]])));
    const url = `${this.api}/v1/${path}?${q}`, hit = pages.get(url);
    if (hit && !fresh && Date.now() - hit.at < CACHE_MS) return hit.page;
    const page = phoenixFetch(url, { priority: "high" }).then((r) => {
      if (!r.ok) throw new Error(`Phoenix history: HTTP ${r.status}`);
      return r.json() as Promise<RawPage>;
    });
    pages.set(url, { at: Date.now(), page });
    page.catch(() => pages.delete(url));
    return page;
  }

  private user = (path: string) => `users/${this.address}/${path}`;
  private next = (p: RawPage) => (p.hasMore ? (p.nextCursor ?? null) : null);

  async trades(cursor?: string, fresh = false): Promise<Page<TradeRow>> {
    const p = await this.get(this.user("positions"), { traderPdaIndex: 0, status: "closed", limit: 50, cursor }, fresh), notes = readNotes(this.address);
    return { rows: (p.data ?? []).map((x) => toTrade(x, notes)), next: this.next(p) };
  }

  /** The trade's own fills, with transaction links from the wallet's fill history. */
  async fills(t: TradeRow): Promise<FillRow[]> {
    const [own, all] = await Promise.all([
      this.get(this.user(`positions/${encodeURIComponent(t.id)}/trades`), { traderPdaIndex: 0, limit: 1000 }),
      t.cursor ? this.get(this.user("trades_v2"), { trader_pda_index: 0, limit: 200, cursor: t.cursor }).catch((): RawPage => ({})) : ({} as RawPage),
    ]);
    const tx = new Map((all.data ?? []).map((x) => [spot(x), str(x.signature)]));
    return (own.data ?? []).map((x) => toFill(x, tx.get(spot(x)) ?? null));
  }

  async orders(cursor?: string): Promise<Page<OrderRow>> {
    const p = await this.get(this.user("orders_v2"), { limit: 200, cursor });
    return { rows: (p.data ?? []).map(toOrder), next: this.next(p) };
  }

  async costs(): Promise<Costs> {
    const [fills, funding] = await Promise.all([this.get(this.user("trades_v2"), { trader_pda_index: 0, limit: 1000 }), this.get(`trader/${this.address}/funding-history`, { traderPdaIndex: 0, limit: 1000 })]);
    return toCosts(fills, funding, readNotes(this.address));
  }

  async coins(cursor?: string): Promise<Page<CoinRow>> {
    const p = await this.get(this.user("collateral-history-v2"), { limit: 200, nextCursor: cursor }), notes = readNotes(this.address);
    return { rows: (p.data ?? []).map((x) => toCoin(x, notes)), next: this.next(p) };
  }

  /** A trade that just ended, once Phoenix's history has it. */
  async justClosed(market: string, side: TradeRow["side"], endedAt: number): Promise<TradeRow | null> {
    const { rows } = await this.trades(undefined, true);
    return rows.find((t) => t.market === market && t.side === side && Math.abs(t.closedAt - endedAt) < 90_000) ?? null;
  }
}
