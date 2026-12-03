"use client";

// The World: a read-only map of real traders' open positions (design: World.dc.html). It never signs anything.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { GOODS, type Good, type Side } from "@/engine/types";
import { track } from "@/analytics/product";
import { FARMS, FARM_ORDER } from "@/game/farms";
import { crewForLeverage, crewLabel, dangerStage, stageText } from "@/game/mapping";
import { gameStore, useGameStore } from "@/store/gameStore";
import { useWorld, worldStore } from "@/store/worldStore";
import { getClosedTrades, getOpenTrades, getPage, getTraderPlots, recordOf } from "@/world/client";
import { STALE_MS, type OpenTrade, type TraderView, type WorldPlot, type WorldSort } from "@/world/types";
import { dark, fp, fu, pc, sg, short } from "../market/format";
import { Notices, draftOf } from "./Notices";
import { PlotScene } from "./Plot";

const SORTS: [WorldSort, string][] = [["biggest", "Biggest harvests"], ["bestRun", "Best run"], ["newest", "Newest activity"]];
const SIDES: [Side | null, string][] = [[null, "Both"], ["long", "Produce (long)"], ["short", "IOU (short)"]];
const sideText = (s: Side) => (s === "long" ? "Produce (long)" : "IOU (short)");
const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const ago = (ms: number) => {
  const m = Math.max(0, Math.floor(ms / 60_000));
  return m < 1 ? "under a minute" : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d`;
};
const dangerInk = (d: number) => ({ quiet: "#1f6e3a", prowling: "#7d5410", attacking: "#a8322a", ablaze: "#a8322a", destroyed: "#a8322a" })[dangerStage(d)];

export function WorldView() {
  const [tab, setTab] = useState<"map" | "favs">("map");
  const [visit, setVisitor] = useState<string | null>(null);
  const setVisit = useCallback((who: string | null) => {
    setVisitor(who);
    if (who) track("trader_visited");
  }, []);
  useEffect(() => {
    track("world_opened");
    const farm = new URLSearchParams(window.location.search).get("farm"); // a link to one trader
    if (!farm || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(farm)) return;
    const t = setTimeout(() => setVisitor(farm), 0);
    return () => clearTimeout(t);
  }, []);
  return (
    <main className="md min-h-dvh bg-[#47aba9]" style={{ backgroundImage: "url(/assets/ts/wbg.webp)" }}>
      <header className="sticky top-0 z-[5] flex flex-wrap items-center gap-x-3.5 gap-y-2 bg-[#161c2e] px-3.5 py-2.5 text-[#fff6e3]">
        <Link href="/" className="md-btn flex min-h-11 items-center px-3 text-[15px] font-bold">
          ← My island
        </Link>
        <div className="mr-auto leading-tight">
          <h1 className="text-[22px] font-bold">The World</h1>
          <p className="text-xs text-[#b8c4d6]">Every plot is a real trader&apos;s open position on Phoenix · read-only</p>
        </div>
        <div className="flex gap-1">
          {(["map", "favs"] as const).map((t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)} className="min-h-10 px-3.5 text-[15px] font-bold" style={tab === t ? { background: "#f4ead0", color: "#161c2e" } : { background: "#26304a", color: "#fff6e3" }}>
              {t === "map" ? "Map" : "Favourites"}
            </button>
          ))}
        </div>
      </header>
      {tab === "map" ? <MapTab onVisit={setVisit} /> : <FavTab onVisit={setVisit} />}
      {visit && <Visit key={visit} authority={visit} onClose={() => setVisit(null)} />}
      <Notices />
    </main>
  );
}

// ---------- map ----------

function MapTab({ onVisit }: { onVisit: (a: string) => void }) {
  const [sort, setSort] = useState<WorldSort>("biggest");
  const [goods, setGoods] = useState<Good[]>([...GOODS]);
  const [side, setSide] = useState<Side | null>(null);
  return (
    <div className="mx-auto max-w-[1320px] p-3.5">
      <div className="mb-3.5 flex flex-wrap items-center gap-2">
        {SORTS.map(([k, l]) => (
          <button key={k} aria-pressed={sort === k} onClick={() => setSort(k)} className="md-seg min-h-10 px-3 text-sm font-semibold">
            {l}
          </button>
        ))}
        <span className="w-2" />
        {FARM_ORDER.map((g) => (
          <button
            key={g}
            aria-pressed={goods.includes(g)}
            onClick={() => setGoods(goods.includes(g) ? (goods.length > 1 ? goods.filter((x) => x !== g) : goods) : [...goods, g])}
            className="md-seg flex min-h-10 items-center gap-1.5 px-3 text-sm font-semibold"
          >
            <span className="h-2.5 w-2.5 border-2 border-[#161c2e]" style={{ background: FARMS[g].colour }} />
            {FARMS[g].name}
          </button>
        ))}
        <span className="w-2" />
        {SIDES.map(([k, l]) => (
          <button key={l} aria-pressed={side === k} onClick={() => setSide(k)} className="md-seg min-h-10 px-3 text-sm font-semibold">
            {l}
          </button>
        ))}
      </div>
      <Plots key={`${sort}-${[...goods].sort().join()}-${side}`} sort={sort} goods={goods} side={side} onVisit={onVisit} />
    </div>
  );
}

function Plots({ sort, goods, side, onVisit }: { sort: WorldSort; goods: Good[]; side: Side | null; onVisit: (a: string) => void }) {
  const [plots, setPlots] = useState<WorldPlot[]>([]);
  const [next, setNext] = useState<number | null>(0);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(0);
  const busy = useRef(false), end = useRef<HTMLDivElement>(null), pages = useRef(0);
  const query = useRef({ sort, goods, side: side ?? undefined });

  const more = useCallback(async () => {
    if (busy.current || next == null) return;
    busy.current = true;
    try {
      const p = await getPage({ ...query.current, offset: next });
      pages.current++;
      setPlots((old) => [...old, ...p.plots.filter((x) => !old.some((o) => o.id === x.id))]);
      setTotal(p.total);
      setNow(Date.now());
      setError(false);
      setNext(p.nextOffset);
    } catch {
      setError(true);
    } finally {
      busy.current = false;
    }
  }, [next]);

  useEffect(() => {
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && !error && void more(), { rootMargin: "400px" });
    io.observe(end.current!);
    return () => io.disconnect();
  }, [more, error]);

  // Every minute: new numbers on the same plots. Nothing moves while the player is looking.
  useEffect(() => {
    const t = setInterval(async () => {
      if (document.hidden) return;
      const read = await Promise.all(Array.from({ length: pages.current }, (_, i) => getPage({ ...query.current, offset: i * 24 }).catch(() => null)));
      const fresh = new Map(read.flatMap((p) => p?.plots ?? []).map((p) => [p.id, p]));
      setPlots((old) => old.map((o) => fresh.get(o.id) ?? o));
      setNow(Date.now());
    }, 60_000);
    return () => clearInterval(t);
  }, []);

  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,232px),1fr))] gap-3.5">
        {plots.map((p) => (
          <PlotCard key={p.id} p={p} now={now} onVisit={onVisit} />
        ))}
        {!plots.length && next != null && !error && Array.from({ length: 12 }, (_, i) => <CardSkeleton key={i} />)}
      </div>
      {error && (
        <div className="md-panel mt-3.5 flex items-center justify-between gap-3 p-4">
          <span>The World could not be read right now.</span>
          <button className="md-btn min-h-11 px-4 font-bold" onClick={() => setError(false)}>
            Try again
          </button>
        </div>
      )}
      {next == null && !error && (
        <div className="mt-3.5 flex min-h-32 flex-col items-center justify-center border-[3px] border-dashed border-[#fff6e3] bg-[#e9fbff]/40 p-4 text-center">
          <span className="text-lg font-bold">{total ? "Edge of the known world" : "No plots match"}</span>
          <span className="text-[13px]">{total ? `${total} farms found. New ones appear as traders open positions.` : "Change the filters above."}</span>
        </div>
      )}
      {!plots.length && next != null && !error && <p className="sr-only" role="status">Reading the map…</p>}
      <div ref={end} className="h-5" />
    </>
  );
}

function CardSkeleton() {
  return (
    <div className="md-panel overflow-hidden p-0" aria-hidden>
      <div className="wp" />
      <div className="flex flex-col gap-2 px-2.5 pb-3 pt-3 motion-safe:animate-pulse">
        <div className="h-4 w-2/3 bg-[#d8c59a]" />
        <div className="h-3 bg-[#e0cfa8]" />
        <div className="h-3 w-4/5 bg-[#e0cfa8]" />
      </div>
    </div>
  );
}

const PlotCard = memo(function PlotCard({ p, now, onVisit }: { p: WorldPlot; now: number; onVisit: (a: string) => void }) {
  const fav = useWorld((s) => s.favourites.includes(p.authority)), you = useGameStore((s) => s.walletAddress === p.authority);
  const age = now - p.readAt;
  return (
    <button onClick={() => onVisit(p.authority)} className="wp-card md-panel flex flex-col overflow-hidden p-0 text-left transition-transform hover:-translate-y-[3px]" style={{ opacity: age > STALE_MS ? 0.55 : 1 }}>
      <div className="relative w-full">
        <PlotScene {...p} />
        <span className="absolute bottom-1.5 left-2 border-2 border-[#2a2018] bg-[#7a5230] px-1.5 text-xs font-semibold text-[#fff6e3]">{short(p.authority)}</span>
        {fav && <span className="absolute right-2 top-1.5 flex h-7 w-7 items-center justify-center border-[3px] border-[#161c2e] bg-[#f2c14e]">★</span>}
        {you && <span className="absolute left-2 top-1.5 border-[3px] border-[#161c2e] bg-[#e8730c] px-1.5 text-xs font-bold text-[#fff6e3]">You</span>}
      </div>
      <div className="flex w-full flex-col gap-1 px-2.5 pb-2.5 pt-2">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-base font-bold">{FARMS[p.good].name} · {p.good}</span>
          <span className="text-[17px] font-bold" style={{ color: dark(p.pnlPct) }}>{pc(p.pnlPct)}</span>
        </div>
        <div className="flex justify-between gap-2 text-xs text-[#5b4a36]">
          <span>{sideText(p.side)} · {crewLabel(crewForLeverage(p.leverage))}</span>
          <span>{money(p.notionalUsdc)}</span>
        </div>
        <div className="flex justify-between gap-2 text-xs">
          <span className="whitespace-nowrap font-semibold" style={{ color: dangerInk(p.danger) }}>{stageText(p.side, p.danger)}</span>
          <span className="text-[#5b4a36]">{age < 60_000 ? "just read" : `read ${ago(age)} ago`}</span>
        </div>
      </div>
    </button>
  );
});

// ---------- favourites ----------

function FavTab({ onVisit }: { onVisit: (a: string) => void }) {
  const favs = useWorld((s) => s.favourites), key = favs.join();
  const [plots, setPlots] = useState<WorldPlot[] | null>(null);
  useEffect(() => {
    if (!key) return;
    let on = true;
    const read = () => getTraderPlots(key.split(",")).then((p) => on && setPlots(p), () => {});
    void read();
    const t = setInterval(() => document.hidden || void read(), 30_000);
    return () => {
      on = false;
      clearInterval(t);
    };
  }, [key]);
  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-2.5 p-3.5">
      <p className="bg-[#161c2e] px-3.5 py-2.5 text-sm text-[#fff6e3]">Starred traders are checked every 30 seconds. You get a notice when one opens, packs up or burns down. Nothing is ever copied automatically.</p>
      {!favs.length && <p className="md-panel p-4">No favourites yet. Open any plot on the map and tap ☆ Favourite.</p>}
      {favs.map((a) => {
        const own = plots?.filter((p) => p.authority === a) ?? [];
        return (
          <div key={a} className="md-panel flex items-center gap-3 px-2.5 py-2">
            <span className="flex h-8 w-8 flex-none items-center justify-center border-[3px] border-[#161c2e] bg-[#f2c14e]">★</span>
            <span className="min-w-0 flex-1 leading-snug">
              <span className="block font-bold">{short(a)}</span>
              {own.map((p) => (
                <span key={p.id} className="block text-[13px] text-[#5b4a36]">
                  Working {FARMS[p.good].produce.toLowerCase()}, {p.side === "long" ? "produce" : "IOU"}, {crewLabel(crewForLeverage(p.leverage))}, {pc(p.pnlPct)} · <b style={{ color: dangerInk(p.danger) }}>{stageText(p.side, p.danger)}</b>
                </span>
              ))}
              {!own.length && <span className="block text-[13px] text-[#5b4a36]">{plots ? "Idle: no gold, lumber or meat farm open" : "Checking…"}</span>}
            </span>
            <button className="md-btn min-h-11 px-3 text-sm font-bold" onClick={() => onVisit(a)}>
              Visit
            </button>
          </div>
        );
      })}
    </div>
  );
}

// ---------- visit ----------

type Trader = Omit<TraderView, "positions">;

function Visit({ authority, onClose }: { authority: string; onClose: () => void }) {
  const [open, setOpen] = useState<OpenTrade[] | null>(null);
  const [record, setRecord] = useState<Trader | null>(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState(0);
  const fav = useWorld((s) => s.favourites.includes(authority));
  const router = useRouter();

  useEffect(() => {
    let on = true;
    const read = () =>
      getOpenTrades(authority).then(
        (o) => on && (setOpen(o.sort((a, b) => b.notionalUsdc - a.notionalUsdc)), setAt(Date.now()), setFailed(false)),
        () => on && setFailed(true),
      );
    void read();
    const t = setInterval(() => document.hidden || void read(), 8000);
    getClosedTrades(authority).then((c) => on && setRecord(recordOf(c, Date.now())), () => {});
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => {
      on = false;
      clearInterval(t);
      window.removeEventListener("keydown", key);
    };
  }, [authority, onClose]);

  const copy = (p: OpenTrade) => {
    worldStore.setState({ draft: draftOf({ ...p, authority }, p.stopPrice, p.takeProfitPrice) });
    track("copy_started", { mode: gameStore.getState().mode });
    router.push("/");
  };

  return (
    <>
      <div className="fixed inset-0 z-[8] bg-[#161c2e]/55" onClick={onClose} />
      <section role="dialog" aria-label={`Trader ${short(authority)}`} className="fixed inset-y-0 right-0 z-[9] flex w-[min(560px,100%)] flex-col overflow-y-auto border-l-4 border-[#161c2e] bg-[#e6d3a6]">
        <div className="sticky top-0 z-[1] flex items-center gap-2.5 border-b-[3px] border-[#161c2e] bg-[#fff6e3] px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-[22px] font-bold leading-tight">{short(authority)}</div>
            <div className="text-[13px] text-[#5b4a36]">{failed ? "Phoenix is busy. Trying again…" : open ? "Live from Phoenix · read-only" : "Walking over…"}</div>
          </div>
          <button className="md-btn min-h-11 px-3 text-sm font-bold" aria-pressed={fav} onClick={() => worldStore.getState().toggleFavourite(authority)}>
            {fav ? "★ Favourite" : "☆ Favourite"}
          </button>
          <button className="md-btn h-11 w-11 text-xl font-bold" aria-label="Back to the World" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="flex flex-col gap-3 px-3.5 pb-5 pt-3">
          {open?.map((p) => <Farm key={p.id} p={p} now={at} onCopy={() => copy(p)} />)}
          {open && !open.length && <p className="md-panel p-4">This farm stands idle: no gold, lumber or meat position is open.</p>}
          <Record r={record} />
        </div>
      </section>
    </>
  );
}

function Farm({ p, now, onCopy }: { p: OpenTrade; now: number; onCopy: () => void }) {
  const guards = p.side === "long" ? "Bulls" : "Bears";
  const stats: [string, string, string, string?][] = [
    ["Size", money(p.notionalUsdc), "position value"],
    ["Price now", fp(p.markPrice), `entered at ${fp(p.entryPrice)}`],
    ["Crew", `×${p.leverage.toFixed(1)}`, "leverage, whole account"],
    ["Result", sg(p.pnlUsdc), `${pc(p.pnlPct)} since entry`, dark(p.pnlUsdc)],
    ["Danger", stageText(p.side, p.danger), p.liqPrice ? `burns down at ${fp(p.liqPrice)}` : "no burn-down price", dangerInk(p.danger)],
    ["Open for", p.openedAt ? ago(now - p.openedAt) : "unknown", "time open"],
    [guards, p.stopPrice ? fp(p.stopPrice) : "none", "stop-loss"],
    ["Shield", p.takeProfitPrice ? fp(p.takeProfitPrice) : "none", "take-profit"],
  ];
  return (
    <div className="md-panel flex flex-col overflow-hidden p-0">
      <PlotScene {...p} stop={p.stopPrice != null} tall />
      <div className="flex flex-col gap-2.5 p-2.5">
        <div className="text-lg font-bold">
          {FARMS[p.good].name} · {p.good} · {sideText(p.side)}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {stats.map(([k, v, sub, ink]) => (
            <div key={k} className="min-w-0 border-[3px] border-[#161c2e] bg-[#fff6e3] px-2 py-1.5 leading-tight">
              <div className="md-label text-[11px] text-[#5b4a36]">{k}</div>
              <div className="text-[15px] font-bold" style={{ color: ink }}>{v}</div>
              <div className="text-[11px] text-[#5b4a36]">{sub}</div>
            </div>
          ))}
        </div>
        <button className="md-btn-gold flex min-h-[60px] flex-col items-center justify-center pb-2 leading-tight" onClick={onCopy}>
          <span className="text-lg font-bold">Copy this harvest</span>
          <span className="text-xs">market and side only · you set the rest</span>
        </button>
      </div>
    </div>
  );
}

function Record({ r }: { r: Trader | null }) {
  return (
    <div className="border-[3px] border-[#161c2e] bg-[#fff6e3]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b-[3px] border-[#161c2e] px-2.5 py-2">
        <span className="text-[17px] font-bold">Record</span>
        {!!r?.last10.length && (
          <span className="text-xs text-[#5b4a36]">
            {r.pnl30dComplete ? "30 days" : "latest 50 trades"}: <b style={{ color: dark(r.pnl30dUsdc) }}>{sg(r.pnl30dUsdc)}</b> · burned down {r.liquidations} time{r.liquidations === 1 ? "" : "s"} lately
          </span>
        )}
      </div>
      {!r && <p className="p-2.5 text-sm">Reading their past trades…</p>}
      {r && !r.last10.length && <p className="p-2.5 text-sm">No closed trades yet.</p>}
      {r?.last10.map((t) => (
        <div key={`${t.symbol}-${t.closedAt}`} className="grid grid-cols-[1fr_auto_auto] gap-3 border-b-2 border-[#e6d3a6] px-2.5 py-1.5 text-[13px]">
          <span>
            {GOODS.includes(t.symbol as Good) ? FARMS[t.symbol as Good].name : t.symbol} · {t.side === "long" ? "produce" : "IOU"}
          </span>
          <span className="text-[#5b4a36]">{new Date(t.closedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
          <span className="min-w-20 text-right font-bold" style={{ color: dark(t.pnlUsdc) }}>
            {t.liquidated ? `Burned down ${fu(t.pnlUsdc)}` : sg(t.pnlUsdc)}
          </span>
        </div>
      ))}
    </div>
  );
}
