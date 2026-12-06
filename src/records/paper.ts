// Paper records: a ledger kept on this device, written as the paper engine reports what happened.
import type { CloseReason, FillReceipt, LedgerEvent, Position } from "@/engine/types";
import { deviceStore, readJson, writeJson, type Store } from "./storage";
import type { CoinRow, CostRow, Costs, Ending, FillRow, OrderRow, Page, Records, TradeRow } from "./types";

export const PAPER_LEDGER_KEY = "bazaar.paperLedger.v1";
const MAX_TRADES = 500, MAX_ROWS = 2000, HOUR = 3_600_000;

/** Newest first. */
export interface Ledger {
  trades: TradeRow[];
  orders: OrderRow[];
  costs: CostRow[];
  coins: CoinRow[];
  /** The open trade, until it ends. */
  open: { id: string; leverage: number; fills: FillRow[] } | null;
}
export const emptyLedger = (): Ledger => ({ trades: [], orders: [], costs: [], coins: [], open: null });

const ENDING: Record<CloseReason, Ending> = { manual: "packedUp", bell: "takeProfit", stopLoss: "stopLoss", liquidated: "liquidated" };
const idOf = (p: Position) => `${p.good}-${p.openedAt}`;
const toFill = (kind: FillRow["kind"], f: FillReceipt): FillRow => ({ at: f.at, kind, price: f.fillPrice, size: f.size, feeUsdc: f.feeUsdc, slippageUsdc: f.slippageUsdc, signature: null, liquidity: f.liquidity ?? null });
const average = (fills: FillRow[], or: number) => {
  const size = fills.reduce((s, f) => s + f.size, 0);
  return size ? fills.reduce((s, f) => s + f.price * f.size, 0) / size : or;
};

/** The ledger after one event. copiedFrom: who the open trade was copied from. */
export function record(l: Ledger, e: LedgerEvent, copiedFrom: string | null = null): Ledger {
  const coin = (kind: CoinRow["kind"], usdc: number, balanceUsdc: number, at: number): CoinRow => ({ id: `${kind}${at}${usdc}`, at, kind, usdc, balanceUsdc });
  const order = (p: Position, f: FillReceipt, buy: boolean, kind: OrderRow["kind"] = "market"): OrderRow => ({ id: `${kind}${f.at}`, at: f.at, market: p.good, kind, buy, price: f.fillPrice, size: f.size, filled: 1, state: "filled" });
  const fees = (f: FillReceipt): CostRow[] => [
    ...(f.slippageUsdc ? [{ id: `s${f.at}`, at: f.at, market: f.good, kind: "slippage" as const, usdc: f.slippageUsdc }] : []),
    ...(f.feeUsdc ? [{ id: `f${f.at}`, at: f.at, market: f.good, kind: "fee" as const, usdc: f.feeUsdc }] : []),
  ];

  if (e.type === "coins") return { ...l, coins: [coin(e.kind, e.usdc, e.balanceUsdc, e.at), ...l.coins].slice(0, MAX_ROWS) };

  if (e.type === "funding") {
    // Visits are minutes apart: one row per market and hour.
    const same = l.costs.findIndex((c) => c.kind === "funding" && c.market === e.good && Math.floor(c.at / HOUR) === Math.floor(e.at / HOUR));
    const usdc = e.usdc + (same >= 0 ? l.costs[same].usdc : 0);
    return { ...l, costs: [{ id: `r${e.good}${e.at}`, at: e.at, market: e.good, kind: "funding" as const, usdc }, ...l.costs.filter((_, i) => i !== same)].slice(0, MAX_ROWS) };
  }

  const p = e.position, id = idOf(p);

  if (e.type === "fill") {
    const adds = e.kind !== "partClose", fill = toFill(e.kind, e.fill);
    const open = l.open?.id === id ? { ...l.open, fills: [...l.open.fills, fill] } : { id, leverage: p.leverage, fills: [fill] };
    return { ...l, open, orders: [order(p, e.fill, (p.side === "long") === adds), ...l.orders].slice(0, MAX_ROWS), costs: [...fees(e.fill), ...l.costs].slice(0, MAX_ROWS) };
  }

  if (e.type === "guards") {
    const want = { stopLoss: p.stopPrice, takeProfit: p.takeProfitPrice } as const;
    const orders = [...l.orders];
    for (const kind of ["stopLoss", "takeProfit"] as const) {
      const i = orders.findIndex((o) => o.kind === kind && o.state === "open"), price = want[kind];
      if (i >= 0 && orders[i].price === price) continue;
      if (i >= 0) orders[i] = { ...orders[i], state: "cancelled" };
      if (price != null) orders.unshift({ id: `${kind}${e.at}`, at: e.at, market: p.good, kind, buy: p.side === "short", price, size: p.size, filled: 0, state: "open" });
    }
    return { ...l, orders: orders.slice(0, MAX_ROWS) };
  }

  if (l.trades.some((t) => t.id === id)) return l; // another tab of the game wrote it first
  const c = e.close, opened = l.open?.id === id ? l.open : null, ending = ENDING[c.reason];
  const last: FillRow = e.fill ? toFill("close", e.fill) : { at: c.at, kind: "liquidation", price: e.exitPrice, size: p.size, feeUsdc: 0, slippageUsdc: 0, signature: null };
  const fills = [...(opened?.fills ?? []), last], ins = fills.filter((f) => f.kind === "open" || f.kind === "increase"), outs = fills.filter((f) => !ins.includes(f));
  const trade: TradeRow = {
    id,
    market: p.good,
    side: p.side,
    openedAt: p.openedAt,
    closedAt: c.at,
    leverageAtOpen: opened?.leverage ?? p.leverage,
    stakeUsdc: c.stakeUsdc,
    entryPrice: average(ins, p.entryPrice),
    exitPrice: average(outs, e.exitPrice),
    size: ins.reduce((s, f) => s + f.size, 0) || p.size,
    priceResultUsdc: c.realizedPnl,
    feesUsdc: c.feesPaid,
    fundingUsdc: c.fundingPaid,
    slippageUsdc: c.slippageUsdc,
    netResultUsdc: c.realizedPnl - c.feesPaid - c.fundingPaid,
    ending,
    guarded: p.stopPrice != null,
    copiedFrom,
    madeOutsideGame: false,
    isEstimate: false,
    fills,
  };
  const orders = l.orders.map((o): OrderRow => (o.state !== "open" ? o : o.kind === ending ? { ...o, filled: 1, state: "filled" } : { ...o, state: "cancelled" }));
  const closing = order(p, { fillPrice: last.price, size: last.size, at: c.at } as FillReceipt, p.side === "short", ending === "liquidated" ? "liquidation" : "market");
  return {
    trades: [trade, ...l.trades].slice(0, MAX_TRADES),
    orders: (ending === "packedUp" || ending === "liquidated" ? [closing, ...orders] : orders).slice(0, MAX_ROWS),
    costs: [...(e.fill ? fees(e.fill) : []), ...l.costs].slice(0, MAX_ROWS),
    coins: ending === "liquidated" ? [coin("liquidation", -(p.collateralUsdc + p.addedMarginUsdc), e.balanceUsdc, c.at), ...l.coins].slice(0, MAX_ROWS) : l.coins,
    open: null,
  };
}

export const readLedger = (store: Store | null = deviceStore()): Ledger => ({ ...emptyLedger(), ...readJson<Partial<Ledger>>(store, PAPER_LEDGER_KEY) });
export const writeEvent = (e: LedgerEvent, copiedFrom: string | null, store: Store | null = deviceStore()) => writeJson(store, PAPER_LEDGER_KEY, record(readLedger(store), e, copiedFrom));

const page = <T>(rows: T[]): Page<T> => ({ rows, next: null });

export class PaperRecords implements Records {
  constructor(private readonly store: Store | null = deviceStore()) {}
  trades = async () => page(readLedger(this.store).trades);
  fills = async (t: TradeRow) => t.fills ?? [];
  orders = async () => page(readLedger(this.store).orders);
  coins = async () => page(readLedger(this.store).coins);
  costs = async (): Promise<Costs> => {
    const l = readLedger(this.store);
    return { ...page(l.costs), priceResults: l.trades.map((t) => ({ at: t.closedAt, market: t.market, usdc: t.priceResultUsdc })) };
  };
}
