"use client";

// The admin page: how much, who, and are players all right. A tool, not part of the game.

import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import { LineChart } from "./LineChart";

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const span = (days: number) => ({ from: iso(Date.now() - (days - 1) * DAY), to: iso(Date.now()) });
const usd = (v: number) => `$${v.toLocaleString("en-US", { maximumFractionDigits: v !== 0 && Math.abs(v) < 100 ? 2 : 0 })}`;
const cents = (v: number) => `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: v !== 0 && Math.abs(v) < 1 ? 4 : 2 })}`;
const int = (v: number) => Math.round(v).toLocaleString("en-US");
const pct = (v: number | null) => (v == null ? "–" : `${(v * 100).toFixed(v > 0 && v < 0.1 ? 1 : 0)}%`);
const when = (t: string | null) => (t ? `${t.slice(0, 10)} ${t.slice(11, 16)}` : "never");

type Range = { from: string; to: string };
interface Head {
  traders: number;
  new_traders: number;
  trades: number;
  fills: number;
  volume: number;
  fees: number;
}
interface Share {
  ended: number;
  opened: number;
  stop_loss: number | null;
  burned_down: number | null;
  high_leverage: number | null;
}
interface Group {
  name: string;
  volume: number;
  trades: number;
  fills: number;
}
interface Trader {
  wallet: string;
  volume: number;
  trades: number;
  burned: number;
  first: string;
  last: string;
  code: string;
}
interface Paid extends Range {
  received: number;
  expected: number;
  note: string | null;
  closed: boolean;
}

export default function Dashboard({ onOut }: { onOut: () => void }) {
  const [range, setRange] = useState<Range>(() => span(30));
  const set = (r: Range) => r.from && r.to && r.from <= r.to && setRange(r);
  const out = () => void fetch("/api/admin/logout", { method: "POST" }).then(onOut);
  const input = "min-h-9 rounded border border-[#bbb] bg-white px-2 text-sm";
  return (
    <main className="flex min-h-dvh w-full flex-col gap-8 bg-white px-[max(16px,calc(50%-590px))] py-5 text-[#191919]" style={{ fontVariantNumeric: "tabular-nums" }}>
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-lg font-bold">Bazaar analytics</h1>
        {[1, 7, 30, 90].map((d) => (
          <button key={d} className={`${input} aria-pressed:border-[#191919] aria-pressed:font-semibold`} aria-pressed={range.from === span(d).from && range.to === span(d).to} onClick={() => set(span(d))}>
            {d === 1 ? "Today" : `${d} days`}
          </button>
        ))}
        <input type="date" aria-label="From" className={input} value={range.from} max={range.to} onChange={(e) => set({ ...range, from: e.target.value })} />
        <input type="date" aria-label="To" className={input} value={range.to} min={range.from} onChange={(e) => set({ ...range, to: e.target.value })} />
        <span className="text-xs text-[#666]">UTC days</span>
        <button className="min-h-9 px-2 text-sm underline" onClick={out}>
          Sign out
        </button>
      </header>
      <Headline range={range} onOut={onOut} />
      <Health range={range} />
      <Trend range={range} />
      <Breakdown range={range} />
      <Traders key={`${range.from}${range.to}`} range={range} />
      <Receipts />
      <Quality range={range} />
      <Section title="Export">
        <p className="flex gap-4 text-sm">
          {["fills", "trades"].map((t) => (
            <a key={t} className="underline" href={`/api/admin/export?table=${t}&from=${range.from}&to=${range.to}`} download>
              {t === "fills" ? "Fills" : "Trades"} as CSV
            </a>
          ))}
        </p>
      </Section>
    </main>
  );
}

/** Keeps the last answer on screen while the next one loads. */
function useView<T>(view: string, query = "", onOut?: () => void) {
  const [data, setData] = useState<T | null>(null), [state, setState] = useState<"loading" | "ready" | "failed">("loading"), [turn, setTurn] = useState(0);
  useEffect(() => {
    let stale = false;
    const load = async () => {
      setState("loading");
      try {
        const r = await fetch(`/api/admin/${view}?${query}`);
        if (stale) return;
        if (r.status === 404 && onOut) return onOut(); // signed out, or taken off the list
        if (!r.ok) throw new Error();
        const next = (await r.json()) as T;
        if (stale) return;
        setData(next);
        setState("ready");
      } catch {
        if (!stale) setState("failed");
      }
    };
    void load();
    return () => void (stale = true);
  }, [view, query, turn, onOut]);
  return { data, state, again: useCallback(() => setTurn((t) => t + 1), []) };
}
const q = (r: Range) => `from=${r.from}&to=${r.to}`;

function Section({ title, note, state = "ready", again, children }: { title: string; note?: ReactNode; state?: string; again?: () => void; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <h2 className="text-base font-bold">{title}</h2>
      {note && <p className="text-xs text-[#666]">{note}</p>}
      <div className="mt-2 overflow-x-auto" style={{ opacity: state === "loading" ? 0.5 : 1 }} aria-busy={state === "loading"}>
        {state === "failed" ? (
          <p role="alert" className="text-sm text-[#a8322a]">
            This did not load.{" "}
            <button className="underline" onClick={again}>
              Try again
            </button>
          </p>
        ) : (
          children
        )}
      </div>
    </section>
  );
}

function Table({ head, rows, empty = "Nothing in this range." }: { head: ReactNode[]; rows: ReactNode[][]; empty?: string }) {
  if (!rows.length) return <p className="text-sm text-[#666]">{empty}</p>;
  const cls = (i: number) => `whitespace-nowrap py-1.5 pr-5 ${i ? "text-right" : "text-left"}`;
  return (
    <table className="text-sm">
      <thead>
        <tr className="border-b border-[#191919]">
          {head.map((h, i) => (
            <th key={i} className={`${cls(i)} font-semibold`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, k) => (
          <tr key={k} className="border-b border-[#e6e6e6]">
            {r.map((c, i) => (
              <td key={i} className={cls(i)}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Headline({ range, onOut }: { range: Range; onOut: () => void }) {
  const { data, state, again } = useView<Record<"today" | "week" | "month" | "range", Head>>("summary", q(range), onOut);
  const line = (name: string, h: Head) => [name, int(h.traders), int(h.new_traders), int(h.trades), int(h.fills), usd(h.volume), cents(h.fees)];
  return (
    <Section title="Headline" note="Live only. Opening and closing both count as volume." state={state} again={again}>
      {data && (
        <Table
          head={["", "Traders", "New traders", "Trades", "Fills", "Volume", "Expected Bazaar fees"]}
          rows={[line("Today", data.today), line("Last 7 days", data.week), line("Last 30 days", data.month), line(`${range.from} to ${range.to}`, data.range)]}
        />
      )}
    </Section>
  );
}

function Health({ range }: { range: Range }) {
  const { data, state, again } = useView<{ now: Share; before: Share }>("health", q(range));
  const tile = (name: string, key: "stop_loss" | "burned_down" | "high_leverage", of: string) =>
    data && (
      <div>
        <div className="text-sm">{name}</div>
        <div className="text-2xl font-semibold">{pct(data.now[key])}</div>
        <div className="text-xs text-[#666]">
          {of} · before: {pct(data.before[key])}
        </div>
      </div>
    );
  return (
    <Section title="Player health" note="Partly reported by players' browsers. “Before” is the same number of days just before this range." state={state} again={again}>
      <div className="flex flex-wrap gap-x-12 gap-y-4">
        {tile("Had a stop loss", "stop_loss", `of ${int(data?.now.ended ?? 0)} ended trades`)}
        {tile("Burned down (liquidated)", "burned_down", `of ${int(data?.now.ended ?? 0)} ended trades`)}
        {tile("Opened above 10x", "high_leverage", `of ${int(data?.now.opened ?? 0)} opened trades`)}
      </div>
    </Section>
  );
}

function Trend({ range }: { range: Range }) {
  const { data, state, again } = useView<{ day: string; volume: number; traders: number }[]>("daily", q(range));
  return (
    <Section title="Trend" state={state} again={again}>
      {data && (
        <>
          <div className="grid gap-6 md:grid-cols-2">
            <LineChart title="Daily volume" points={data.map((d) => ({ day: d.day, value: d.volume }))} format={usd} />
            <LineChart title="Daily traders" points={data.map((d) => ({ day: d.day, value: d.traders }))} format={int} />
          </div>
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer">Show as a table</summary>
            <Table head={["Day", "Volume", "Traders"]} rows={[...data].reverse().map((d) => [d.day, usd(d.volume), int(d.traders)])} />
          </details>
        </>
      )}
    </Section>
  );
}

const NAMES: Record<string, string> = { external: "Own wallet", privy: "Privy wallet", long: "Long", short: "Short", market: "Market", limit: "Limit", stopLoss: "Stop loss", takeProfit: "Take profit", liquidation: "Liquidation", exchange: "Closed by Phoenix" };
function Breakdown({ range }: { range: Range }) {
  const { data, state, again } = useView<Record<"good" | "side" | "walletKind" | "fillType", Group[]>>("breakdown", q(range));
  const part = (title: string, rows: Group[]) => <Table head={[title, "Volume", "Trades", "Fills"]} rows={rows.map((g) => [NAMES[g.name] ?? g.name, usd(g.volume), int(g.trades), int(g.fills)])} />;
  return (
    <Section title="Breakdown" state={state} again={again}>
      {data && (data.good.length ? (
        <div className="flex flex-wrap items-start gap-x-12 gap-y-6">
          {part("Farm", data.good)}
          {part("Side", data.side)}
          {part("Wallet", data.walletKind)}
          {part("Fill type", data.fillType)}
        </div>
      ) : (
        <p className="text-sm text-[#666]">Nothing in this range.</p>
      ))}
    </Section>
  );
}

function Traders({ range }: { range: Range }) {
  const [sort, setSort] = useState("volume"), [offset, setOffset] = useState(0);
  const { data, state, again } = useView<{ rows: Trader[]; more: boolean }>("traders", `${q(range)}&sort=${sort}&offset=${offset}`);
  const by = (key: string, name: string) => (
    <button key={key} className={sort === key ? "underline" : ""} aria-pressed={sort === key} onClick={() => (setSort(key), setOffset(0))}>
      {name}
      {sort === key && " ↓"}
    </button>
  );
  return (
    <Section title="Traders" note="The Mixpanel ID finds the same player there." state={state} again={again}>
      {data && (
        <>
          <Table
            head={["Wallet", by("volume", "Volume"), by("trades", "Trades"), by("burned", "Burn-downs"), by("first", "First seen"), by("last", "Last seen"), "Mixpanel ID"]}
            rows={data.rows.map((t) => [
              <a key="w" className="font-mono underline" href={`/world?farm=${t.wallet}`} target="_blank" rel="noreferrer" title={t.wallet}>
                {t.wallet.slice(0, 6)}…{t.wallet.slice(-4)}
              </a>,
              usd(t.volume),
              int(t.trades),
              int(t.burned),
              when(t.first),
              when(t.last),
              <span key="c" className="select-all font-mono text-xs">
                {t.code}
              </span>,
            ])}
          />
          {(offset > 0 || data.more) && (
            <p className="mt-2 flex gap-4 text-sm">
              <button className="underline disabled:opacity-40" disabled={!offset} onClick={() => setOffset(offset - 50)}>
                Previous 50
              </button>
              <button className="underline disabled:opacity-40" disabled={!data.more} onClick={() => setOffset(offset + 50)}>
                Next 50
              </button>
            </p>
          )}
        </>
      )}
    </Section>
  );
}

function Receipts() {
  const { data, state, again } = useView<{ paid: Paid[]; waiting: (Range & { expected: number })[] }>("receipts");
  const [f, setF] = useState({ from: "", to: "", received: "", note: "" }), [note, setNote] = useState("");
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await fetch("/api/admin/receipts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...f, received: f.received.trim() === "" ? NaN : Number(f.received) }) }).catch(() => null);
    setNote(r?.ok ? "Saved." : "Not saved. Check the dates and the amount.");
    if (!r?.ok) return;
    setF({ from: "", to: "", received: "", note: "" });
    again();
  };
  const gap = (p: Paid) => {
    const d = p.received - p.expected, off = p.closed && Math.abs(d) > 0.05 * Math.max(p.expected, p.received);
    return <span className={off ? "font-semibold text-[#a8322a]" : ""}>{`${d < 0 ? "−" : "+"}${cents(Math.abs(d))}${off ? " · check" : ""}`}</span>;
  };
  const input = "min-h-9 rounded border border-[#bbb] px-2 text-sm";
  const field = (k: keyof typeof f, label: string, type = "text") => (
    <label className="flex flex-col text-xs text-[#666]">
      {label}
      <input className={`${input} text-[#191919]`} type={type} inputMode={k === "received" ? "decimal" : undefined} required={k !== "note"} maxLength={200} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </label>
  );
  return (
    <Section title="Reconciliation" note="Expected fees beside what the Flight dashboard paid. A gap over 5% in a finished period is marked." state={state} again={again}>
      {data && (
        <Table
          head={["Period", "Expected", "Received", "Difference", "Note"]}
          rows={[...data.waiting.map((w) => [`${w.from} to ${w.to}`, cents(w.expected), "not entered", "", ""]), ...data.paid.map((p) => [`${p.from} to ${p.to}`, cents(p.expected), cents(p.received), <Fragment key="g">{gap(p)}</Fragment>, p.note ?? ""])]}
          empty="No fees yet."
        />
      )}
      <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => void save(e)}>
        {field("from", "From", "date")}
        {field("to", "To", "date")}
        {field("received", "Received, USDC")}
        {field("note", "Note")}
        <button className={`${input} font-semibold`}>Add payment</button>
        <span role="status" className="text-sm">
          {note}
        </span>
      </form>
    </Section>
  );
}

function Quality({ range }: { range: Range }) {
  const { data, state, again } = useView<{ unmatched: number | null; routed: number | null; last_run: string | null }>("quality", q(range));
  return (
    <Section title="Data quality" state={state} again={again}>
      {data && (
        <ul className="text-sm leading-relaxed">
          <li>
            <b>{pct(data.unmatched)}</b> of volume is not yet matched to Phoenix. Normally about one day&apos;s worth.
          </li>
          <li>
            <b>{pct(data.routed)}</b> of trades carry Bazaar&apos;s builder account, which proves they came from the game. The rest are real Phoenix trades reported to Bazaar.
          </li>
          <li>
            Nightly check last ran: <b>{when(data.last_run)}</b>
            {data.last_run && " UTC"}. Closes by stop loss, take profit and liquidation appear only after it runs.
          </li>
        </ul>
      )}
    </Section>
  );
}
