"use client";

// The Town hall (SPEC-TOWNHALL-PRIVY.md): the player's whole trading record, read-only, as a ledger.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { track } from "@/analytics/product";
import type { FarmId } from "@/engine/types";
import { NewsLog } from "./News";
import { PLACES, farmOf } from "@/game/farms";
import { crewForLeverage, defenderOf, herd } from "@/game/mapping";
import { PaperRecords } from "@/records/paper";
import { PhoenixRecords } from "@/records/phoenix";
import { toCsv, totalsOf, type Totals } from "@/records/totals";
import { type Book, type CoinRow, type CostRow, type Costs, type Ending, type FillRow, type OrderRow, type Page, type Records, type TradeRow } from "@/records/types";
import { gameStore, useGameStore, working } from "@/store/gameStore";
import { uiStore } from "@/store/uiStore";
import { useWorld } from "@/store/worldStore";
import { useBalances } from "@/wallet/balances";
import { TITLE } from "../Summary";
import { dark, fa, fp, fu, sg, sgs, short } from "./format";

const DAY = 86_400_000, STEP = 25, AUTO_PAGES = 10;
const TABS = [
  ["now", "Now", "What do I have open right now?"],
  ["trades", "Trades", "What trades have I made and how did each end?"],
  ["orders", "Orders", "What did I ask the exchange to do?"],
  ["costs", "Costs", "What has trading cost me?"],
  ["coins", "Coins", "Where did my coins go in and out?"],
  ["burns", "Burn-downs", "When was I liquidated?"],
  ["totals", "Totals", "How am I doing overall?"],
  ["news", "Messenger's log", "What has the messenger told me?"],
] as const;
type Tab = (typeof TABS)[number][0];

interface Cell {
  t: string;
  /** For the CSV, when the text on screen is not the plain value. */
  raw?: string | number;
  ink?: string;
  bold?: boolean;
}
interface Table<R> {
  head: string[];
  cols: string;
  minW: number;
  empty: string;
  cells(r: R): Cell[];
  load(r: Records, cursor?: string): Promise<Page<R>>;
  keep?(r: R): boolean;
}
type Row = { id: string; market?: string; at?: number; closedAt?: number };
const timeOf = (r: Row) => r.closedAt ?? r.at ?? 0;

const RED = "#c4372b", MUTED = "#5f5140";
const when = (t: number): Cell => ({ t: new Date(t).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }), raw: new Date(t).toISOString() });
const farmName = (m: string) => {
  const { name } = farmOf(gameStore.getState().assigned, m);
  return name === m ? m : `${m} · ${name}`;
};
const farm = (m: string): Cell => ({ t: farmName(m), raw: m });
const money = (n: number | null, text: string, ink?: string, bold?: boolean): Cell => (n == null ? { t: "–", raw: "", ink: MUTED } : { t: text, raw: +n.toFixed(6), ink, bold });
const size = (n: number) => String(+n.toPrecision(5));
const crew = (lev: number | null): Cell => (lev == null ? { t: "–", raw: "", ink: MUTED } : { t: `${crewForLeverage(lev)} · ×${lev}`, raw: lev });

const REASON = { packedUp: "manual", takeProfit: "bell", stopLoss: "stopLoss", liquidated: "liquidated" } as const;
const ending = (t: Pick<TradeRow, "ending" | "side">) => (t.ending === "exchange" ? "Closed by Phoenix" : TITLE[REASON[t.ending]](herd(defenderOf(t.side))));

const trades: Table<TradeRow> = {
  head: ["Closed", "Farm", "Crates", "Net", "Net %", "Ending", "Crew", "Coins", "Entry", "Exit", "Price", "Tolls", "Rent", "Bandits", "Opened"],
  cols: "112px 104px 96px 104px 70px 190px 64px 80px 80px 80px 86px 76px 76px 70px 112px",
  minW: 1530,
  empty: "Your closed trades will be listed here.",
  load: (r, c) => r.trades(c),
  cells: (t) => {
    const about = t.isEstimate ? "~" : "", tag = t.copiedFrom ? ` · copied from ${short(t.copiedFrom)}` : t.madeOutsideGame ? " · made outside Bazaar" : "";
    return [
      when(t.closedAt),
      farm(t.market),
      { t: t.side === "long" ? "Full · long" : "Empty · short", raw: t.side },
      money(t.netResultUsdc, about + sg(t.netResultUsdc), dark(t.netResultUsdc), true),
      t.stakeUsdc ? { t: `${sg((t.netResultUsdc / t.stakeUsdc) * 100).slice(0, -1)}%`, raw: +((t.netResultUsdc / t.stakeUsdc) * 100).toFixed(2), ink: dark(t.netResultUsdc) } : { t: "–", raw: "", ink: MUTED },
      { t: ending(t) + tag, ink: t.ending === "liquidated" ? RED : undefined, bold: t.ending === "liquidated" },
      crew(t.leverageAtOpen),
      money(t.stakeUsdc, fu(t.stakeUsdc ?? 0)),
      money(t.entryPrice, fp(t.entryPrice)),
      money(t.exitPrice, fp(t.exitPrice)),
      money(t.priceResultUsdc, sg(t.priceResultUsdc), dark(t.priceResultUsdc)),
      money(t.feesUsdc, about + sgs(-t.feesUsdc)),
      money(t.fundingUsdc, t.fundingUsdc ? sgs(-t.fundingUsdc) : "0.00"),
      money(t.slippageUsdc, fa(t.slippageUsdc ?? 0), MUTED),
      when(t.openedAt),
    ];
  },
};

const burns: Table<TradeRow> = {
  head: ["Time", "Farm", "Crates", "Crew", "Coins lost", "On guard"],
  cols: "120px 110px 110px 80px 110px minmax(140px,1fr)",
  minW: 720,
  empty: "No burn-downs. Liquidations would be listed here.",
  load: trades.load,
  keep: (t) => t.ending === "liquidated",
  cells: (t) => [
    when(t.closedAt),
    farm(t.market),
    { t: t.side === "long" ? "Full · long" : "Empty · short", raw: t.side },
    crew(t.leverageAtOpen),
    money(-t.netResultUsdc, fu(Math.max(0, -t.netResultUsdc)), RED, true),
    t.guarded == null ? { t: "not known", ink: MUTED } : t.guarded ? { t: "Yes · Overrun", ink: RED, bold: true } : { t: "No" },
  ],
};

const KIND: Record<OrderRow["kind"], string> = { market: "Market", limit: "Limit", stopLoss: "Stop-loss line", takeProfit: "Shield", trigger: "Line or shield", liquidation: "Burn-down" };
const STATE: Record<OrderRow["state"], string> = { open: "Waiting", filled: "Filled", partly: "Partly filled", cancelled: "Cancelled" };
const orders: Table<OrderRow> = {
  head: ["Time", "Farm", "Kind", "Side", "Price", "Size", "Filled", "State"],
  cols: "120px 110px 120px 70px 100px 100px 70px minmax(110px,1fr)",
  minW: 800,
  empty: "Orders you place will be listed here.",
  load: (r, c) => r.orders(c),
  cells: (o) => [
    when(o.at),
    farm(o.market),
    { t: KIND[o.kind] },
    { t: o.buy ? "Buy" : "Sell" },
    money(o.price, fp(o.price)),
    money(o.size, size(o.size)),
    { t: `${Math.round(o.filled * 100)}%`, raw: o.filled },
    { t: STATE[o.state], ink: o.state === "cancelled" ? MUTED : undefined },
  ],
};

const COST: Record<CostRow["kind"], string> = { fee: "Toll", funding: "Rent", slippage: "Bandits" };
const costs: Table<CostRow> = {
  head: ["Time", "Farm", "Kind", "Amount"],
  cols: "130px 120px 110px minmax(110px,1fr)",
  minW: 480,
  empty: "Your tolls, rent and bandit losses will be listed here.",
  load: (r) => r.costs(),
  cells: (c) => [when(c.at), farm(c.market), { t: COST[c.kind] }, money(-c.usdc, sgs(-c.usdc), dark(-c.usdc), true)],
};

const COIN: Record<CoinRow["kind"], string> = { deposit: "Loaded", withdrawal: "Taken home", margin: "Fence built", liquidation: "Burned down", transfer: "Moved between accounts", swap: "Swapped" };
const coins: Table<CoinRow> = {
  head: ["Time", "Kind", "Amount", "Balance after"],
  cols: "130px 180px 120px minmax(120px,1fr)",
  minW: 560,
  empty: "Deposits, withdrawals and fences will be listed here.",
  load: (r, c) => r.coins(c),
  cells: (c) => [when(c.at), { t: COIN[c.kind] }, money(c.usdc, sg(c.usdc), dark(c.usdc), true), money(c.balanceUsdc, fu(c.balanceUsdc ?? 0))],
};

const TABLES = { trades, orders, costs, coins, burns } as unknown as Record<Exclude<Tab, "now" | "totals" | "news">, Table<Row>>;

export default function TownHall() {
  const mode = useGameStore((s) => s.mode);
  const address = useGameStore((s) => s.walletAddress);
  const [book, setBook] = useState<Book>(mode);
  const [tab, setTab] = useState<Tab>(() => (uiStore.getState().hall === "news" ? "news" : "trades"));
  const records = useMemo<Records | null>(() => (book === "paper" ? new PaperRecords() : address ? new PhoenixRecords(address) : null), [book, address]);
  const close = () => uiStore.setState({ hall: false });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && uiStore.setState({ hall: false });
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const key = `${book}-${address}-${tab}`;

  return (
    <div className="absolute inset-0 z-[9] flex items-stretch justify-center p-2 min-[720px]:p-3" style={{ background: "rgba(22,28,46,.6)" }}>
      <section role="dialog" aria-modal="true" aria-labelledby="hall-title" className="flex w-full max-w-[1100px] select-text flex-col overflow-hidden rounded-[14px] border-4 border-[#161c2e] bg-[#f4ead0]">
        <header className="flex flex-wrap items-center gap-x-3.5 gap-y-2 bg-[#161c2e] px-3.5 py-2.5 text-[#fff6e3]">
          <div className="mr-auto flex min-w-0 flex-1 flex-col leading-tight">
            <h2 id="hall-title" className="text-[22px] font-bold">
              Town hall
            </h2>
            <span className="text-xs text-[#b8c4d6]">{book === "paper" ? "Paper book · kept on this device" : address ? `Live book · ${short(address)} · from Phoenix's public history` : "Live book"}</span>
          </div>
          <button className="md-btn order-2 h-11 w-11 flex-none text-xl font-bold min-[560px]:order-3" onClick={close} aria-label="Close">
            ×
          </button>
          <div className="order-3 flex w-full gap-[3px] bg-[#26304a] p-[3px] min-[560px]:order-2 min-[560px]:w-auto">
            {(["paper", "live"] as const).map((b) => (
              <button key={b} aria-pressed={book === b} onClick={() => setBook(b)} className={`min-h-10 flex-1 whitespace-nowrap px-3.5 text-sm font-bold ${book === b ? "bg-[#f4ead0] text-[#161c2e]" : "text-[#f4ead0]"}`}>
                {b === "paper" ? "Paper book" : "Live book"}
              </button>
            ))}
          </div>
        </header>
        <nav className="flex flex-none gap-1 overflow-x-auto border-b-[3px] border-[#161c2e] bg-[#e6d3a6] px-2.5 pt-2">
          {TABS.map(([id, label]) => (
            <button key={id} aria-pressed={tab === id} onClick={() => (setTab(id), track("town_hall_opened", { tab: id }))} className={`min-h-[42px] flex-none rounded-t-lg border-[3px] border-b-0 border-[#161c2e] px-3.5 text-[15px] font-bold ${tab === id ? "bg-[#f4ead0]" : "bg-[#c9b48a]"}`}>
              {label}
            </button>
          ))}
        </nav>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3.5 pb-5 pt-3">
          <p className="text-sm text-[#4e4232]">{TABS.find((t) => t[0] === tab)![2]}</p>
          {tab === "news" ? (
            <NewsLog />
          ) : tab === "now" ? (
            <NowTab book={book} />
          ) : !records ? (
            <Box>Connect a wallet to read its Live book.</Box>
          ) : tab === "totals" ? (
            <TotalsTab key={key} records={records} />
          ) : (
            <ListTab key={key} tab={tab} table={TABLES[tab]} records={records} live={book === "live"} />
          )}
        </div>
      </section>
    </div>
  );
}

const Box = ({ children }: { children: ReactNode }) => <div className="border-[3px] border-dashed border-[#161c2e] bg-[#fff6e3] p-4 text-center text-[15px]">{children}</div>;

function Cards({ cards }: { cards: [string, string, string, string?][] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-2">
      {cards.map(([k, v, sub, ink]) => (
        <div key={k} className="flex flex-col border-[3px] border-[#161c2e] bg-[#fff6e3] px-2.5 py-2 leading-tight">
          <span className="md-label text-[11px] text-[#5b4a36]">{k}</span>
          <span className="text-xl font-bold" style={{ color: ink }}>
            {v}
          </span>
          <span className="text-xs text-[#5f5140]">{sub}</span>
        </div>
      ))}
    </div>
  );
}

// ---------- lists ----------

/** Pages of rows, newest first. Mounted fresh for each book and tab. */
function usePages<R>(load: (cursor?: string) => Promise<Page<R>>) {
  const [s, set] = useState<{ rows: R[]; next: string | null | undefined; since?: number; failed: boolean; pages: number }>({ rows: [], next: undefined, failed: false, pages: 0 });
  const first = useRef(load), busy = useRef(false);
  const read = useRef((cursor?: string) => {
    if (busy.current) return;
    busy.current = true;
    void first.current(cursor).then(
      (p) => {
        busy.current = false;
        set((o) => ({ rows: cursor ? [...o.rows, ...p.rows] : p.rows, next: p.next, since: p.since, failed: false, pages: o.pages + 1 }));
      },
      () => {
        busy.current = false;
        set((o) => ({ ...o, failed: true }));
      },
    );
  });
  useEffect(() => read.current(), []);
  const { next } = s;
  return { ...s, loading: next === undefined && !s.failed, more: () => next && read.current(next), retry: () => read.current(next ?? undefined) };
}

const Failed = ({ retry }: { retry: () => void }) => (
  <Box>
    Phoenix&apos;s history did not answer.{" "}
    <button className="font-bold underline" onClick={retry}>
      Try again
    </button>
  </Box>
);

function Pick<T extends string>({ value, options, onPick }: { value: T; options: readonly (readonly [T, string])[]; onPick: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(([id, l]) => (
        <button key={id} aria-pressed={value === id} onClick={() => onPick(id)} className="md-seg min-h-10 px-2.5 text-[13px] font-semibold">
          {l}
        </button>
      ))}
    </div>
  );
}

const PERIODS = [["7", "7 days"], ["30", "30 days"], ["all", "All"]] as const;
const ENDINGS: readonly (readonly [Ending | "any", string])[] = [["any", "Any ending"], ["packedUp", "Packed up"], ["takeProfit", "Shield held"], ["stopLoss", "Held the line"], ["liquidated", "Burned down"]];

function ListTab({ tab, table, records, live }: { tab: keyof typeof TABLES; table: Table<Row>; records: Records; live: boolean }) {
  const list = usePages((c) => table.load(records, c));
  const [per, setPer] = useState<"7" | "30" | "all">("30");
  const [market, setMarket] = useState<string>("all");
  const [side, setSide] = useState<"any" | "long" | "short">("any");
  const [end, setEnd] = useState<Ending | "any">("any");
  const [shown, setShown] = useState(STEP);
  const [open, setOpen] = useState<string | null>(null);
  const [now] = useState(Date.now);
  const cut = per === "all" ? 0 : now - +per * DAY, hasTrades = tab === "trades" || tab === "burns";
  const fits = (r: { at: number; market?: string }) => r.at >= cut && (market === "all" || r.market === market);

  const markets = [...new Set(list.rows.flatMap((r) => r.market ?? []))].sort();
  const rows = list.rows.filter((r) => {
    if (!fits({ at: timeOf(r), market: r.market }) || (table.keep && !table.keep(r))) return false;
    const t = r as TradeRow;
    return !hasTrades || ((side === "any" || t.side === side) && (end === "any" || t.ending === end));
  });
  const oldest = list.rows.length ? timeOf(list.rows.at(-1)!) : Infinity;
  const older = !!list.next && oldest >= cut;
  const more = () => {
    setShown((n) => n + STEP);
    if (shown + STEP > rows.length && older) list.more();
  };
  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([toCsv(table.head, rows.slice(0, shown).map((r) => table.cells(r).map((c) => c.raw ?? c.t)))], { type: "text/csv" }));
    Object.assign(document.createElement("a"), { href: url, download: `bazaar-${tab}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Pick value={per} options={PERIODS} onPick={(v) => (setPer(v), setShown(STEP))} />
        {tab !== "coins" && <Pick value={market} options={[["all", "All markets"], ...markets.map((g) => [g, g] as const)]} onPick={(v) => (setMarket(v), setShown(STEP))} />}
        {hasTrades && <Pick value={side} options={[["any", "Both sides"], ["long", "Long"], ["short", "Short"]]} onPick={setSide} />}
        {tab === "trades" && (
          <select aria-label="Ending" value={end} onChange={(e) => setEnd(e.target.value as Ending | "any")} className="min-h-10 border-[3px] border-[#161c2e] bg-[#f4ead0] px-2 text-[13px] font-semibold">
            {ENDINGS.map(([id, l]) => (
              <option key={id} value={id}>
                {l}
              </option>
            ))}
          </select>
        )}
        <button className="md-btn-gold ml-auto min-h-10 px-3 text-[13px] font-bold" disabled={!rows.length} onClick={exportCsv}>
          Export CSV
        </button>
      </div>
      {tab === "costs" && !list.loading && !list.failed && <CostSummary rows={rows as CostRow[]} records={records} fits={fits} span={list.since != null && list.since > cut ? ` since ${when(list.since).t}` : per === "all" ? "" : ` in the last ${per} days`} />}
      {list.since != null && list.since > cut && <p className="text-[13px] text-[#4e4232]">Complete since {when(list.since).t}. Older costs are in Phoenix&apos;s own export.</p>}
      {list.loading && <Box>The clerk is fetching your records…</Box>}
      {list.failed && <Failed retry={list.retry} />}
      {!list.loading && !list.failed && !rows.length && !older && <Box>{list.rows.some((r) => !table.keep || table.keep(r)) ? "Nothing matches these filters." : table.empty}</Box>}
      {rows.length > 0 && (
        <div className="flex-none overflow-x-auto border-[3px] border-[#161c2e] bg-[#fff6e3]">
          <div role="table" style={{ minWidth: table.minW }}>
            <div role="row" className="md-label grid gap-2 bg-[#161c2e] px-2.5 py-2 text-[11px] text-[#fff6e3]" style={{ gridTemplateColumns: table.cols }}>
              {table.head.map((h) => (
                <span role="columnheader" key={h}>
                  {h}
                </span>
              ))}
            </div>
            {rows.slice(0, shown).map((r) => {
              const burned = hasTrades && (r as TradeRow).ending === "liquidated", can = tab === "trades", on = open === r.id;
              const cells = table.cells(r).map((c, i) => (
                <span role="cell" key={i} title={c.t} className="truncate" style={{ color: c.ink, fontWeight: c.bold ? 700 : undefined }}>
                  {c.t}
                </span>
              ));
              const cls = "grid w-full items-center gap-2 border-b-2 border-[#e6d3a6] px-2.5 py-2 text-left text-[13px]", style = { gridTemplateColumns: table.cols, background: burned ? "#f6d6cf" : undefined };
              return (
                <div key={r.id} className="[contain-intrinsic-size:auto_38px] [content-visibility:auto]">
                  {can ? (
                    <button role="row" aria-expanded={on} className={`${cls} hover:bg-[#f4ead0]`} style={style} onClick={() => setOpen(on ? null : r.id)}>
                      {cells}
                    </button>
                  ) : (
                    <div role="row" className={cls} style={style}>
                      {cells}
                    </div>
                  )}
                  {on && <Fills trade={r as unknown as TradeRow} records={records} />}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {!list.loading && !list.failed && (shown < rows.length || older) && <More key={`${shown}-${list.pages}`} auto={list.pages < AUTO_PAGES || shown < rows.length} onMore={more} />}
      {live && (
        <p className="text-[13px] text-[#4e4232]">
          Figures come from Phoenix. “~” marks a figure Bazaar added to. For official records, use{" "}
          <a className="underline" href="https://docs.phoenix.trade/history-export" target="_blank" rel="noopener noreferrer">
            Phoenix&apos;s own history export
          </a>
          .
        </p>
      )}
    </>
  );
}

/** Loads more when it scrolls into view; a plain button once a lot has been loaded. */
function More({ auto, onMore }: { auto: boolean; onMore: () => void }) {
  const ref = useRef<HTMLButtonElement>(null), go = useRef(onMore);
  useEffect(() => {
    if (!auto || !ref.current) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && (io.disconnect(), go.current()));
    io.observe(ref.current);
    return () => io.disconnect();
  }, [auto]);
  return (
    <button ref={ref} className="md-btn min-h-11 flex-none px-4 text-sm font-semibold" onClick={onMore}>
      Show more
    </button>
  );
}

const FILL: Record<FillRow["kind"], string> = { open: "Opened", increase: "Extra crew", partClose: "Part sent home", close: "Closed", liquidation: "Burned down" };

function Fills({ trade, records }: { trade: TradeRow; records: Records }) {
  const { rows, loading, failed, retry } = usePages<FillRow>(async () => ({ rows: await records.fills(trade), next: null }));
  return (
    <div className="sticky left-0 flex flex-col gap-1.5 border-b-2 border-[#c9b48a] bg-[#e6d3a6] px-3 py-2 text-[13px]" style={{ width: "min(100%, calc(100vw - 60px))" }}>
      {loading && "Reading the fills…"}
      {failed && <Failed retry={retry} />}
      {rows.map((f, i) => (
        <div key={i} className="flex flex-wrap gap-x-4 gap-y-0.5">
          <span className="min-w-[110px] font-bold">{FILL[f.kind]}</span>
          <span>{when(f.at).t}</span>
          <span>at {fp(f.price)}</span>
          <span>
            {size(f.size)} {trade.market}
          </span>
          <span>
            toll {fa(f.feeUsdc)}
            {f.liquidity && (
              <span className="ml-1.5 border-2 border-[#161c2e] px-1 text-[11px] font-bold" style={{ background: f.liquidity === "maker" ? "#ffe08a" : "#fff6e3" }}>
                {f.liquidity === "maker" ? "Trap" : "Now"}
              </span>
            )}
          </span>
          {f.slippageUsdc != null && <span>bandits {fa(f.slippageUsdc)}</span>}
          {f.signature && (
            <a className="text-[#9a3326] underline" href={`https://solscan.io/tx/${f.signature}`} target="_blank" rel="noopener noreferrer">
              {short(f.signature)} ↗
            </a>
          )}
        </div>
      ))}
    </div>
  );
}

function CostSummary({ rows, records, fits, span }: { rows: CostRow[]; records: Records; fits: (r: { at: number; market?: string }) => boolean; span: string }) {
  const { rows: results } = usePages<Costs["priceResults"][number]>(async () => ({ rows: (await records.costs()).priceResults, next: null }));
  const sum = (k: CostRow["kind"]) => rows.filter((r) => r.kind === k).reduce((s, r) => s + r.usdc, 0);
  const fee = sum("fee"), rent = sum("funding"), slip = sum("slippage"), price = results.filter(fits).reduce((s, r) => s + r.usdc, 0), cost = fee + rent;
  return (
    <>
      <Cards cards={[["Tolls", fee ? sgs(-fee) : "0.00", "trading fees", dark(-fee)], [rent < 0 ? "Rebate" : "Rent", rent ? sgs(-rent) : "0.00", "funding", dark(-rent)], ["Bandits", rows.some((r) => r.kind === "slippage") ? fa(slip) : "–", "slippage · already in the price result", MUTED]]} />
      {rows.length > 0 && cost > 0 && (
        <p className="bg-[#161c2e] px-3 py-2 text-sm text-[#fff6e3]">
          {price > cost ? `Costs took ${Math.round((cost / price) * 100)}% of your price result${span}.` : `Your price result${span || " overall"} was ${sg(price)} USDC, and tolls and rent took ${fa(cost)} more.`}
        </p>
      )}
    </>
  );
}

// ---------- totals ----------

function TotalsTab({ records }: { records: Records }) {
  const list = usePages((c) => records.trades(c));
  const { next, pages, more } = list, go = useRef(more);
  useEffect(() => {
    go.current = more;
  });
  useEffect(() => {
    if (next && pages < AUTO_PAGES) go.current();
  }, [next, pages]);
  const [now] = useState(Date.now);
  if (list.failed) return <Failed retry={list.retry} />;
  if (list.loading || (next && pages < AUTO_PAGES)) return <Box>The clerk is adding up {list.rows.length ? `${list.rows.length} trades` : "your trades"}…</Box>;
  if (!list.rows.length) return <Box>Your totals will be shown here after your first closed trade.</Box>;
  const T = [7, 30, Infinity].map((d) => totalsOf(list.rows.filter((t) => t.closedAt >= now - d * DAY)));
  const trade = (t: TradeRow | null) => (t ? `${sg(t.netResultUsdc)} · ${t.market}` : "–");
  const figures: [string, (t: Totals) => string, ((t: Totals) => number)?][] = [
    ["Net result (USDC)", (t) => sg(t.net), (t) => t.net],
    ["Trades closed", (t) => String(t.trades)],
    ["Ended in profit", (t) => (t.trades ? `${t.wins} · ${Math.round((t.wins / t.trades) * 100)}%` : "–")],
    ["Average net per trade", (t) => sg(t.average), (t) => t.average],
    ["Best trade", (t) => trade(t.best), (t) => t.best?.netResultUsdc ?? 0],
    ["Worst trade", (t) => trade(t.worst), (t) => t.worst?.netResultUsdc ?? 0],
    ["Tolls", (t) => (t.fees ? sgs(-t.fees) : "0.00")],
    ["Rent", (t) => (t.funding ? sgs(-t.funding) : "0.00")],
    ["Bandits (already in the price result)", (t) => (t.slippage == null ? "–" : fa(t.slippage))],
    ["Trades with guards on duty", (t) => (t.guarded == null ? "–" : `${Math.round(t.guarded * 100)}%`)],
    ["Burn-downs", (t) => String(t.liquidations)],
    ["Longest safe streak", (t) => `${t.safeStreak} trade${t.safeStreak === 1 ? "" : "s"}`],
  ];
  const grid = "grid grid-cols-[minmax(170px,1.6fr)_repeat(3,minmax(100px,1fr))] gap-2 px-2.5 py-2";
  return (
    <>
      <div className="flex-none overflow-x-auto border-[3px] border-[#161c2e] bg-[#fff6e3]">
        <div className="min-w-[540px]">
          <div className={`${grid} md-label bg-[#161c2e] text-[11px] text-[#fff6e3]`}>
            {["Figure", "7 days", "30 days", "All time"].map((h) => (
              <span key={h}>{h}</span>
            ))}
          </div>
          {figures.map(([k, text, sign]) => (
            <div key={k} className={`${grid} border-b-2 border-[#e6d3a6] text-sm`}>
              <span>{k}</span>
              {T.map((t, i) => (
                <span key={i} className="font-bold" style={{ color: sign && t.trades ? dark(sign(t)) : undefined }}>
                  {text(t)}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
      {next && <p className="text-[13px] text-[#4e4232]">“All time” covers your last {list.rows.length} trades.</p>}
    </>
  );
}

// ---------- now ----------

function NowTab({ book }: { book: Book }) {
  const ids = useGameStore((s) => working(s).join());
  const open = ids ? (ids.split(",") as FarmId[]) : [];
  return (
    <>
      {open.map((id, i) => (
        <NowFarm key={id} id={id} book={book} balances={i === open.length - 1} />
      ))}
      {!open.length && <NowFarm id="gold" book={book} balances />}
    </>
  );
}

function NowFarm({ id, book, balances: withBalances }: { id: FarmId; book: Book; balances: boolean }) {
  const engine = useGameStore((s) => s.farms[id].engine);
  const address = useGameStore((s) => s.walletAddress);
  const danger = useGameStore((s) => s.farms[id].farm?.danger.value ?? 0);
  const from = useWorld((s) => s.copiedFrom);
  const live = book === "live", sol = useBalances(live ? address : null, 30_000)?.sol;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (engine?.mode !== book) return <Box>{live ? "Switch the game to Live to see your open Live trade here." : "Switch the game to Paper to see your open Paper trade here."}</Box>;
  const p = engine.position;
  const balances: [string, string, string, string?][] = [
    ["Coins at home", fu(engine.walletUsdc), "USDC in your wallet"],
    ["Coins at market", fu(engine.marketUsdc), "USDC ready to trade"],
    ...(live ? [["Fee SOL", sol == null ? "…" : sol.toFixed(4), "for Solana's network fees"] as [string, string, string]] : []),
  ];
  if (!p)
    return (
      <>
        <Box>Nothing open. Your open trade will show here and update every second.</Box>
        <Cards cards={balances} />
      </>
    );
  const guards = herd(defenderOf(p.side)), where = live ? "held by Phoenix" : "watched by this page", min = Math.max(0, Math.floor((now - p.openedAt) / 60_000));
  const away = p.liqPrice > 0 ? Math.abs(p.markPrice - p.liqPrice) / p.markPrice : null;
  return (
    <Cards
      cards={[
        ["Farm", `${p.good} · ${PLACES[id].name}`, `${p.side === "long" ? "full crates (long)" : "empty crates (short)"}${from?.good === p.good && from.side === p.side ? ` · copied from ${short(from.authority)}` : ""}`],
        ["Net result", sg(p.netPnl), "USDC · price − tolls − rent", dark(p.netPnl)],
        ["Price result", sg(p.unrealizedPnl), "from price alone", dark(p.unrealizedPnl)],
        ["Tolls so far", fa(p.feesPaid), "trading fees"],
        ["Rent so far", sgs(-p.fundingPaid), "funding"],
        ["Crew", `${crewForLeverage(p.leverage)} · ×${p.leverage}`, "leverage"],
        ["Coins loaded", fu(p.collateralUsdc + p.addedMarginUsdc), p.addedMarginUsdc ? `${fu(p.addedMarginUsdc)} of it fences` : "margin"],
        ["Size", `${size(p.size)} ${p.good}`, "position size"],
        ["Entry", fp(p.entryPrice), "average price"],
        ["Mark", fp(p.markPrice), "price now"],
        ["Burn-down", p.liqPrice > 0 ? fp(p.liqPrice) : "none", away == null ? "liquidation" : `${(away * 100).toFixed(1)}% away · danger ${Math.round(danger * 100)}%`, danger >= 0.5 ? RED : undefined],
        [`${guards}' line`, p.stopPrice != null ? fp(p.stopPrice) : "none", p.stopPrice != null ? `stop-loss · ${where}` : "stop-loss"],
        ["Shield", p.takeProfitPrice != null ? fp(p.takeProfitPrice) : "none", p.takeProfitPrice != null ? `take-profit · ${where}` : "take-profit"],
        ["Time open", min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`, "since the first fill"],
        ...(withBalances ? balances : []),
      ]}
    />
  );
}
