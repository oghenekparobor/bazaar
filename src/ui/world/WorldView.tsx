"use client";

// The World as an open sea (SPEC-UPDATE-3.md, whales and weather from SPEC-UPDATE-4.md): every boat is one real trader's
// open trade on Phoenix. Read-only: nothing on this page can place a trade. Copy only prefills the Trip panel on the island.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import type { AssetClass, FarmId, Side } from "@/engine/types";
import { reachOf } from "@/engine/volatility";
import { track } from "@/analytics/product";
import { FARM_ORDER, PLACES } from "@/game/farms";
import { HULLS, SeaScene } from "@/game/sea/Sea";
import { boatSize, hullColour, krakenStage, type KrakenStage } from "@/game/seaMapping";
import { canSwitch, gameStore } from "@/store/gameStore";
import { useWorld, worldStore } from "@/store/worldStore";
import type { Boards, BoardRow } from "@/world/boards";
import { getBoards, getClosedTrades, getOpenTrades, getTraderBoats, recordOf } from "@/world/client";
import type { BoatExit, OpenTrade, TraderView, WhaleSighting, WindLevel, WorldBoat, WorldSort } from "@/world/types";
import { WHALE_NAMES } from "@/world/whales";
import { dark, fp, fu, pc, sg } from "../market/format";
import { Fleet } from "./fleet";
import { Notices, draftOf } from "./Notices";

const SORTS: [WorldSort, string][] = [["biggest", "Biggest"], ["bestRun", "Best run"], ["newest", "Newest"]];
const CLASSES: [AssetClass | "", string][] = [["", "All assets"], ["crypto", "Crypto"], ["equity", "Stocks"], ["etf", "ETFs"], ["commodity", "Commodities"], ["fx", "FX"]];
const SIDES: [Side | null, string][] = [[null, "Both"], ["long", "Long · produce"], ["short", "Short · IOU"]];
const STAGE_TEXT: Record<KrakenStage, string> = { calm: "Calm water", shadow: "Shadow below", gripping: "Tentacles on the hull", wrapped: "Wrapped by the kraken", sunk: "Going under" };
const STAGE_BG: Record<KrakenStage, string> = { calm: "#1f7a40", shadow: "#2a5f86", gripping: "#8a4a12", wrapped: "#b3261e", sunk: "#161c2e" };
const WIND_WORD: Record<WindLevel, string> = { calm: "calm", breeze: "breeze", strong: "strong wind", gale: "gale" };
const LANES: [string, string][] = [["#63bfb2", "Shallows · calm"], ["#3489a8", "Open water · shadow below"], ["#22507a", "Deep water · tentacles on the hull"], ["#131b36", "The trench · wrapped, then sunk"]];
const PANEL_W = 400;
const LABEL: CSSProperties = { fontFamily: "var(--font-silkscreen), monospace" };
const short = (a: string) => `${a.slice(0, 4)}...${a.slice(-4)}`;
const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const ago = (ms: number) => {
  const m = Math.max(0, Math.floor(ms / 60_000));
  return m < 1 ? "under a minute" : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d`;
};
const agoShort = (ms: number) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s ago` : `${ago(ms)} ago`);

type Tab = "sea" | "boards" | "favs";

export function WorldView() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("sea");
  const [sort, setSort] = useState<WorldSort>("biggest");
  const [assetClass, setClass] = useState<AssetClass | undefined>();
  const [symbol, setSymbol] = useState<string | undefined>();
  const [side, setSide] = useState<Side | undefined>();
  const [flags, setFlags] = useState({ sample: false, debug: false, ready: false });
  const [picked, setPicked] = useState<WorldBoat | null>(null);
  const [whale, setWhale] = useState<WhaleSighting | null>(null);
  const [copying, setCopying] = useState<OpenTrade & { authority: string } | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  // The fleet changes outside React; each change hands it back here, so render reads it from state, never from a ref.
  const [view, setView] = useState<{ fleet: Fleet | null; n: number }>({ fleet: null, n: 0 });
  // Once a second: the clock and the boats in view, for the count and the whale card.
  const [clock, setClock] = useState({ now: 0, inView: 0 });
  const host = useRef<HTMLDivElement>(null), fleet = useRef<Fleet | null>(null), scene = useRef<SeaScene | null>(null);
  const favCount = useWorld((s) => s.favourites.length);

  // Page options from the address: ?sample=1 for the sample sea, &debug=1 for its controls, ?farm=<wallet> to open a trader.
  useEffect(() => {
    track("world_opened");
    const q = new URLSearchParams(window.location.search);
    const t = setTimeout(() => setFlags({ sample: q.get("sample") === "1", debug: q.get("debug") === "1" && process.env.NODE_ENV !== "production", ready: true }), 0);
    return () => clearTimeout(t);
  }, []);

  const show = useCallback((b: WorldBoat | null) => {
    setPicked(b);
    scene.current?.select(b?.id ?? null);
    if (fleet.current) fleet.current.focus = b?.symbol ?? null;
    if (b) track("trader_visited");
  }, []);

  useEffect(() => {
    if (!flags.ready || !host.current) return;
    const css = getComputedStyle(host.current), fonts = { pixel: css.getPropertyValue("--font-silkscreen") || "monospace", ui: css.getPropertyValue("--font-pixelify") || "sans-serif" };
    void document.fonts?.load(`11px ${fonts.pixel}`).catch(() => {});
    const f = new Fleet(
      { sort, assetClass, symbol, side },
      flags.sample,
      () => scene.current?.visibleSlots() ?? [0, 0],
      (a) => worldStore.getState().favourites.includes(a),
      () => setView((v) => ({ fleet: f, n: v.n + 1 })),
    );
    const s = new SeaScene(
      host.current,
      f,
      {
        pick: (id) => (setWhale(null), show(id ? (f.get(id)?.boat ?? null) : null)),
        whale: (id) => setWhale(f.whale(id)),
        home: () => router.push("/"),
        nearEnd: () => void f.more(),
      },
      fonts,
    );
    fleet.current = f;
    scene.current = s;
    void f.more().then(async () => {
      const who = new URLSearchParams(window.location.search).get("farm");
      if (!who || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(who)) return;
      const e = await f.find(who);
      if (!e) return;
      s.scrollToSlot(e.slot, e.id, PANEL_W);
      show(e.boat);
    });
    void f.readWhales();
    void f.readWeather();
    const refresh = setInterval(() => document.hidden || (void f.refresh(), void f.readWeather()), 60_000);
    const whales = setInterval(() => document.hidden || void f.readWhales(), 30_000);
    const tick = setInterval(() => {
      f.tick();
      const [a, b] = s.visibleSlots();
      setClock({ now: Date.now(), inView: [...f.entries()].filter((e) => !e.exit && e.slot >= a && e.slot <= b).length });
    }, 1000);
    const keys = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === "ArrowRight") s.scrollBy(240, true);
      else if (e.key === "ArrowLeft") s.scrollBy(-240, true);
      else if (e.key === "Home") s.scrollHome();
    };
    window.addEventListener("keydown", keys);
    return () => {
      clearInterval(refresh);
      clearInterval(whales);
      clearInterval(tick);
      window.removeEventListener("keydown", keys);
      s.dispose();
      fleet.current = null;
      scene.current = null;
    };
  }, [flags, sort, assetClass, symbol, side, router, show]);

  /** Move the sea to a trader's boat (their fleet, a favourite, a board, a whale) and open it. */
  const findAtSea = useCallback(
    async (authority: string, sym?: string) => {
      setTab("sea");
      const f = fleet.current, e = f && (await f.find(authority, sym));
      if (!e) {
        setMissing(authority);
        return false;
      }
      setMissing(null);
      setWhale(null);
      scene.current?.scrollToSlot(e.slot, e.id, window.innerWidth > 760 ? PANEL_W : 0);
      show(e.boat);
      return true;
    },
    [show],
  );

  const f = view.fleet;
  // Phone: the filters and the key fold away behind one bar, so the sea is in view.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const shown = `${filtersOpen ? "flex" : "hidden"} sm:flex`;
  const summary = [
    SORTS.find(([k]) => k === sort)?.[1],
    assetClass ? CLASSES.find(([k]) => k === assetClass)?.[1] : null,
    symbol,
    side ? SIDES.find(([k]) => k === side)?.[1] : null,
  ].filter(Boolean).join(" · ");
  const filter = (fn: () => void) => () => (show(null), setWhale(null), fn());
  const tabs: [Tab, string][] = [["sea", "Sea"], ["boards", "Leaderboards"], ["favs", `Favourites · ${favCount}`]];

  return (
    <main className="md flex min-h-dvh flex-col bg-[#1d2540] text-[#161c2e]" style={{ fontFamily: "var(--font-pixelify), system-ui, sans-serif" }}>
      <header className="sticky top-0 z-[20] flex flex-wrap items-center gap-x-3.5 gap-y-2.5 bg-[#161c2e] px-3.5 pb-2.5 text-[#fff6e3] shadow-[0_4px_0_rgba(0,0,0,.25)]" style={{ paddingTop: "calc(10px + env(safe-area-inset-top))" }}>
        <Link href="/" className="md-btn flex min-h-11 items-center px-3 text-[15px] font-bold">
          ← My island
        </Link>
        <div className="mr-auto flex flex-col leading-[1.05]">
          <span className="text-[22px]" style={LABEL}>
            The open sea
          </span>
          <span className="text-xs text-[#b8c4d6]">{flags.sample ? "Made-up boats for a preview. Not real traders." : "Every boat is one real trader's open trade on Phoenix · read-only"}</span>
        </div>
        <div className="md-panel md-tabs" role="tablist" aria-label="World">
          {tabs.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className="min-h-10 px-3.5 text-[15px] font-bold">
              {l}
            </button>
          ))}
        </div>
      </header>

      {/* The sea stays mounted under the other tabs, so it keeps its place. */}
      <div className={tab === "sea" ? "contents" : "hidden"}>
        <button
          className="md-btn mx-3.5 mt-2.5 flex min-h-11 items-center justify-between gap-2 px-3 text-left text-[14px] font-bold sm:hidden"
          aria-expanded={filtersOpen}
          aria-controls="sea-filters"
          onClick={() => setFiltersOpen((o) => !o)}
        >
          <span className="flex min-w-0 flex-col leading-tight">
            <span>Filters and key</span>
            <span className="truncate text-[11px] font-normal">
              {summary} · {clock.inView} of {f?.total ?? 0} in view
            </span>
          </span>
          <span aria-hidden className="text-base">{filtersOpen ? "▴" : "▾"}</span>
        </button>
        <div id="sea-filters" className={`${shown} flex-wrap items-center gap-x-2.5 gap-y-2 px-3.5 py-2.5 text-[13px]`}>
          <div className="md-panel md-tabs" role="group" aria-label="Sort">
            {SORTS.map(([k, l]) => (
              <button key={k} aria-pressed={sort === k} onClick={filter(() => setSort(k))} className="min-h-10 px-3 font-bold">
                {l}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-[#fff6e3]">
            Asset type
            <select className="md-btn md-select min-h-10 pl-3 font-bold" value={assetClass ?? ""} onChange={(e) => filter(() => (setClass((e.target.value || undefined) as AssetClass | undefined), setSymbol(undefined)))()}>
              {CLASSES.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-[#fff6e3]">
            Ticker
            <select className="md-btn md-select min-h-10 pl-3 font-bold" value={symbol ?? ""} onChange={(e) => filter(() => setSymbol(e.target.value || undefined))()}>
              <option value="">Every ticker</option>
              {(f?.symbols ?? []).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <div className="md-panel md-tabs" role="group" aria-label="Side">
            {SIDES.map(([k, l]) => (
              <button key={l} aria-pressed={(side ?? null) === k} onClick={filter(() => setSide(k ?? undefined))} className="min-h-10 px-3 font-bold">
                {l}
              </button>
            ))}
          </div>
          <span className="ml-auto text-xs text-[#d6dcea]">
            {clock.inView} of {f?.total ?? 0} boats in view · trades open under 5 min hidden · refreshed every 60s
          </span>
        </div>
        <div className={`${shown} flex-wrap items-center gap-x-3.5 gap-y-1.5 px-3.5 pb-2 text-xs text-[#fff6e3]`}>
          <span className="text-[11px] text-[#b8c4d6]" style={LABEL}>
            Further from shore = closer to liquidation
          </span>
          {LANES.map(([c, l]) => (
            <span key={l} className="flex items-center gap-1.5">
              <span className="h-3.5 w-3.5 border-2 border-[#fff6e3]" style={{ background: c }} />
              {l}
            </span>
          ))}
          <span className="text-[#b8c4d6]">At sea, the kraken is what bears are on your farm. Wind is volatility, rain is a squall.</span>
        </div>

        <div className="relative h-[clamp(420px,calc(100dvh-210px),760px)] overflow-hidden border-y-4 border-[#161c2e]">
          <div ref={host} className="absolute inset-0" />
          {/* The sea is a canvas: this list is for screen readers. */}
          <ul className="sr-only" aria-label="Boats on the sea">
            {[...(f?.entries() ?? [])].slice(0, 48).map((e) => (
              <li key={e.id}>
                <button onClick={() => show(e.boat)}>
                  {short(e.boat.authority)}: {e.boat.symbol} {e.boat.side}, {money(e.boat.notionalUsdc)}, {pc(e.boat.pnlPct)}, {STAGE_TEXT[krakenStage(e.boat.danger)]}
                </button>
              </li>
            ))}
          </ul>
          {f && <Weather fleet={f} symbol={symbol} picked={picked} right={picked ? PANEL_W + 10 : 10} />}
          {flags.sample && (
            <span className="absolute left-2.5 top-2.5 z-[5] border-[3px] border-[#161c2e] bg-[#f2c14e] px-2 py-px text-[11px]" style={LABEL}>
              Sample data
            </span>
          )}
          {f?.error && (
            <div className="md-panel absolute left-1/2 top-14 z-[6] flex -translate-x-1/2 items-center gap-3 px-3 py-2 text-sm">
              The sea could not be read right now.
              <button className="md-btn min-h-9 px-3 font-bold" onClick={() => void f.more()}>
                Try again
              </button>
            </div>
          )}
          {missing && (
            <div className="md-panel absolute left-1/2 top-14 z-[6] flex -translate-x-1/2 items-center gap-3 px-3 py-2 text-sm">
              {short(missing)} has no boat on this stretch of sea. Try clearing the filters.
              <button className="md-btn h-9 w-9 font-bold" aria-label="Dismiss" onClick={() => setMissing(null)}>
                ×
              </button>
            </div>
          )}
          {!picked && !copying && !flags.sample && <CopyTip />}
          {whale && <WhaleCard w={whale} now={clock.now} sample={flags.sample} onClose={() => setWhale(null)} onBoat={whale.authority ? () => void findAtSea(whale.authority!, whale.symbol) : null} />}
          <button className="md-btn absolute left-2.5 top-1/2 z-[5] h-11 w-11 text-xl font-bold" aria-label="Scroll the sea left" onClick={() => scene.current?.scrollBy(-480, true)}>
            ◀
          </button>
          <button className="md-btn absolute top-1/2 z-[5] h-11 w-11 text-xl font-bold" style={{ right: picked ? PANEL_W + 10 : 10 }} aria-label="Scroll the sea right" onClick={() => scene.current?.scrollBy(480, true)}>
            ▶
          </button>
          {flags.debug && flags.sample && picked && f && <Debug fleet={f} id={picked.id} />}
          {picked && <BoatPanel key={picked.id} boat={picked} sample={flags.sample} fleet={f} onClose={() => show(null)} onFind={findAtSea} onCopy={setCopying} />}
        </div>
        {flags.sample && f && <WeatherPreview fleet={f} picked={picked} />}
        <p className="px-3.5 pb-4 pt-2 text-xs leading-relaxed text-[#b8c4d6]">
          Each flag shows its own market&apos;s wind: volatility over the last 5 minutes against that market&apos;s normal. Limp, fluttering, straight out, or snapping with a torn edge. Sea-wide wind follows the boat you opened, then the ticker filter, then the windiest market in view. Rain
          is a squall: one violent move in the last minute. Weather never moves a boat between lanes. A whale is one very large trade in that market: it surfaces beside a boat flying that ticker, stays 20 seconds and dives. A buy spouts, a sell slaps its tail, a leviathan
          breaches and rocks the boats near it. Boat size = trade size (skiff under 1,000 USDC, sloop to 25,000, galleon above). Sail colour = result, hull colour = trader, cargo = produce for a long and IOU crates for a short, crew = leverage band. A harpooner means a stop
          loss is set, a lantern marks a favourite, a faded boat has not been read for 5 minutes.
        </p>
      </div>

      {tab === "boards" && <Leaderboards onFind={(a) => void findAtSea(a)} />}
      {tab === "favs" && <Favourites onFind={(a) => void findAtSea(a)} />}
      {copying && <CopyDialog t={copying} onClose={() => setCopying(null)} onGo={() => router.push("/")} />}
      <Notices />
    </main>
  );
}

// ---------- weather on the sea ----------

function Weather({ fleet, symbol, picked, right }: { fleet: Fleet; symbol?: string; picked: WorldBoat | null; right: number }) {
  const w = fleet.weatherOf(), wx = fleet.weather();
  const why = picked && w?.symbol === picked.symbol ? "follows the open boat" : symbol && w?.symbol === symbol ? "follows the ticker filter" : "windiest market in view";
  const move = w?.squall ?? (fleet.forced.squall ? -0.009 : null);
  return (
    <>
      {wx.squall && w && (
        <div role="status" className="absolute left-1/2 top-2.5 z-[6] -translate-x-1/2 whitespace-nowrap border-[3px] border-[#8cc3c4] bg-[#161c2e] px-3 py-1 text-[15px] font-bold text-[#fff6e3]">
          Squall: {w.symbol} {move == null ? "moved sharply" : `${move < 0 ? "down" : "up"} ${Math.abs(move * 100).toFixed(1)}%`} in a minute
        </div>
      )}
      <div className="absolute top-2.5 z-[5] flex max-w-[230px] flex-col border-[3px] border-[#161c2e] bg-[rgba(22,28,46,.88)] px-2.5 py-0.5 leading-tight text-[#fff6e3]" style={{ right }}>
        <span className="text-[11px]" style={LABEL}>
          Wind{w ? ` · ${w.symbol}` : ""}: {WIND_WORD[wx.wind]}
        </span>
        <span className="text-[11px] text-[#b8c4d6]">{w ? `${w.windRatio.toFixed(1)}× its normal 5-minute range · ${why}` : "Reading the markets…"}</span>
      </div>
    </>
  );
}

/** Sample sea only: preview the weather and send a whale. */
function WeatherPreview({ fleet, picked }: { fleet: Fleet; picked: WorldBoat | null }) {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const winds: (WindLevel | undefined)[] = [undefined, "calm", "breeze", "strong", "gale"];
  const tier = useRef<1 | 2 | 3>(1);
  return (
    <div className="flex flex-wrap items-center gap-2 px-3.5 pt-2.5 text-[13px] text-[#fff6e3]">
      <span className="text-[11px] text-[#b8c4d6]" style={LABEL}>
        Preview weather · sample sea only
      </span>
      <div className="md-panel md-tabs" role="group" aria-label="Wind">
        {winds.map((w) => (
          <button key={w ?? "live"} aria-pressed={fleet.forced.wind === w} className="min-h-10 px-3 font-bold" onClick={() => (fleet.force({ wind: w }), bump())}>
            {w ? w[0].toUpperCase() + w.slice(1) : "As read"}
          </button>
        ))}
      </div>
      <button
        className="md-btn min-h-10 px-3 font-bold"
        onClick={() => {
          const t = tier.current;
          tier.current = ((t % 3) + 1) as 1 | 2 | 3;
          fleet.sendWhale(picked?.symbol ?? "SOL", t, t === 2 ? "sell" : "buy");
        }}
      >
        Send a whale
      </button>
      <button aria-pressed={!!fleet.forced.squall} className={`${fleet.forced.squall ? "md-btn-gold" : "md-btn"} min-h-10 px-3 font-bold`} onClick={() => (fleet.force({ squall: !fleet.forced.squall || undefined }), bump())}>
        {fleet.forced.squall ? "Stop the squall" : "Start a squall"}
      </button>
    </div>
  );
}

function WhaleCard({ w, now, sample, onClose, onBoat }: { w: WhaleSighting; now: number; sample: boolean; onClose: () => void; onBoat: (() => void) | null }) {
  const real = !sample && !w.id.startsWith("debug") && !w.id.startsWith("sample");
  const row = (k: string, v: ReactNode) => (
    <span className="flex justify-between gap-3">
      <span>{k}</span>
      <span className="font-bold">{v}</span>
    </span>
  );
  return (
    <div role="dialog" aria-label="Whale sighting" className="md-panel absolute left-2.5 top-11 z-[7] w-[min(270px,calc(100%-20px))] overflow-hidden !p-0">
      <div className="flex items-center gap-2 border-b-[3px] border-[#161c2e] bg-[#fff6e3] py-1.5 pl-2.5 pr-2">
        <span className="flex-1 text-[18px] font-bold leading-tight">
          {WHALE_NAMES[w.tier]} · {w.symbol}
        </span>
        <button className="md-btn h-9 w-9 text-lg font-bold" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="flex flex-col gap-0.5 px-2.5 py-2 text-sm">
        {row("Size", `${money(w.notionalUsdc)} USDC`)}
        {w.avgPrice > 0 && row("Price", fp(w.avgPrice))}
        {w.side && row("Side", w.side === "buy" ? "Bought" : "Sold")}
        {row("When", now ? agoShort(Math.max(0, now - w.at)) : "just now")}
        {real ? (
          row(
            "Proof",
            <a href={`https://solscan.io/tx/${w.id}`} target="_blank" rel="noreferrer" className="text-[#9a3326] underline">
              View transaction
            </a>,
          )
        ) : (
          <span className="text-[11px] text-[#5b4a36]">Sample sighting. On live data this links to the transaction on a Solana explorer.</span>
        )}
        {onBoat && (
          <button className="md-btn mt-1 min-h-10 text-sm font-bold" onClick={onBoat}>
            See their boat
          </button>
        )}
      </div>
      <div className="bg-[#161c2e] px-2.5 py-1.5 text-xs leading-snug text-[#fff6e3]">A large trade is not a signal. Whales are often hedging or closing.</div>
    </div>
  );
}

// ---------- the boat panel ----------

type Trader = Omit<TraderView, "positions">;

/** What the panel shows for a trade: live from Phoenix, or the feed's reading until that arrives. */
function asTrade(b: WorldBoat): OpenTrade {
  return { ...b, stopPrice: null, takeProfitPrice: null };
}

function BoatPanel({
  boat, sample, fleet, onClose, onFind, onCopy,
}: { boat: WorldBoat; sample: boolean; fleet: Fleet | null; onClose: () => void; onFind: (a: string, s?: string) => Promise<boolean>; onCopy: (t: OpenTrade & { authority: string }) => void }) {
  const [open, setOpen] = useState<OpenTrade[] | null>(null);
  const [record, setRecord] = useState<Trader | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(0);
  const fav = useWorld((s) => s.favourites.includes(boat.authority));

  useEffect(() => {
    let on = true;
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    if (sample) {
      const t = setTimeout(() => on && (setOpen([asTrade(boat)]), setRecord({ last10: [], pnl30dUsdc: 0, pnl30dComplete: true, liquidations: 0 }), setNow(Date.now())), 0);
      return () => ((on = false), clearTimeout(t), window.removeEventListener("keydown", key));
    }
    // Live while the panel is open, every few seconds.
    const read = () =>
      getOpenTrades(boat.authority).then(
        (o) => {
          if (!on) return;
          setOpen(o.sort((a, b) => b.notionalUsdc - a.notionalUsdc));
          setNow(Date.now());
          setFailed(false);
          fleet?.learnStops(boat.authority, o);
        },
        () => on && setFailed(true),
      );
    void read();
    const t = setInterval(() => document.hidden || void read(), 8000);
    getClosedTrades(boat.authority).then((c) => on && setRecord(recordOf(c, Date.now())), () => {});
    return () => {
      on = false;
      clearInterval(t);
      window.removeEventListener("keydown", key);
    };
  }, [boat, sample, fleet, onClose]);

  const live = open?.find((t) => t.symbol === boat.symbol && t.side === boat.side) ?? open?.find((t) => t.symbol === boat.symbol) ?? null;
  const trade = live ?? (open == null ? asTrade(boat) : null);
  const others = (open ?? []).filter((t) => t !== live);
  const toggle = () => worldStore.getState().toggleFavourite(boat.authority);

  return (
    <section
      role="dialog"
      aria-label={`Boat of ${short(boat.authority)}`}
      className="fixed inset-x-0 bottom-0 z-[30] flex max-h-[74dvh] flex-col overflow-y-auto border-t-4 border-[#161c2e] bg-[#e6d3a6] min-[761px]:absolute min-[761px]:inset-y-0 min-[761px]:left-auto min-[761px]:right-0 min-[761px]:max-h-none min-[761px]:border-l-4 min-[761px]:border-t-0"
      style={{ width: undefined }}
    >
      <style>{`@media (min-width:761px){[aria-label="Boat of ${short(boat.authority)}"]{width:${PANEL_W}px}}`}</style>
      <div className="sticky top-0 z-[1] flex items-center gap-2 border-b-[3px] border-[#161c2e] bg-[#fff6e3] px-2.5 py-2">
        <span className="h-[22px] w-[22px] flex-none border-[3px] border-[#161c2e]" style={{ background: HULLS[hullColour(boat.authority)] }} title="Hull colour: all this trader's boats share it" />
        <div className="min-w-0 flex-1">
          <div className="text-[20px] font-bold leading-none">{short(boat.authority)}</div>
          <div className="text-xs text-[#5b4a36]">{sample ? "Sample boat · not a real trader" : failed ? "Phoenix is busy. Trying again…" : open ? "Live from Phoenix · read-only" : "Rowing over…"}</div>
        </div>
        <button className={`${fav ? "md-btn-gold" : "md-btn"} flex min-h-11 items-center gap-1.5 px-2.5 text-[13px] font-bold`} aria-pressed={fav} title="A lantern on the mast marks a favourite" onClick={toggle}>
          <span aria-hidden className="h-5 w-3.5 bg-[url(/assets/sea/lantern.webp)] bg-no-repeat" />
          {fav ? "Lit" : "Light"}
        </button>
        <button className="md-btn h-11 w-11 text-xl font-bold" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="flex flex-col gap-2.5 px-3 pb-4 pt-2.5">
        {trade ? (
          <ThisTrade t={trade} boat={boat} now={now || boat.readAt} fleet={fleet} />
        ) : (
          <p className="md-panel p-3 text-sm">This trader has no {boat.symbol} trade open any more. Their record is below.</p>
        )}
        <div className="border-[3px] border-[#161c2e] bg-[#fff6e3]">
          <div className="flex items-baseline justify-between border-b-[3px] border-[#161c2e] px-2.5 py-1.5">
            <span className="text-[15px] font-bold">Their fleet</span>
            <span className="text-[11px] text-[#5b4a36]">tap a row to sail to it</span>
          </div>
          {!others.length && <div className="px-2.5 py-1.5 text-[13px] text-[#5b4a36]">{open ? "No other open trades." : "Reading…"}</div>}
          {others.map((t) => (
            <button key={t.id} className="grid min-h-11 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b-2 border-[#e6d3a6] px-2.5 py-1 text-left text-[13px] hover:bg-[#f4ead0]" onClick={() => void onFind(boat.authority, t.symbol)}>
              <span className="bg-[#161c2e] px-1.5 py-px text-[11px] text-[#fff6e3]" style={LABEL}>
                {t.symbol}
              </span>
              <span>
                {t.side === "long" ? "Long" : "Short"} · {money(t.notionalUsdc)}
              </span>
              <span className="font-bold" style={{ color: dark(t.pnlPct) }}>
                {pc(t.pnlPct)}
              </span>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button className="md-btn-gold flex min-h-14 flex-col items-center justify-center leading-tight disabled:opacity-60" disabled={!trade} onClick={() => trade && onCopy({ ...trade, authority: boat.authority })}>
            <span className="text-[17px] font-bold">Copy this harvest</span>
            <span className="text-[11px]">asset and side only</span>
          </button>
          <button className="md-btn min-h-14 text-base font-bold" aria-pressed={fav} onClick={toggle}>
            {fav ? "Put out lantern" : "Light lantern"}
          </button>
        </div>
        <Record r={record} />
        <button className="md-btn min-h-11 text-[15px] font-bold" onClick={onClose}>
          Close
        </button>
      </div>
    </section>
  );
}

function ThisTrade({ t, boat, now, fleet }: { t: OpenTrade; boat: WorldBoat; now: number; fleet: Fleet | null }) {
  const stage = krakenStage(t.danger), away = t.liqPrice ? Math.abs(t.markPrice - t.liqPrice) / t.markPrice : null;
  const w = fleet?.weatherFor(t.symbol) ?? null, wx = w?.wind;
  const reach = w ? reachOf(w.range5m, t.markPrice, t.liqPrice) : null;
  const stats: [string, string, string, string?][] = [
    ["Size", money(t.notionalUsdc), `${boatSize(t.notionalUsdc)} · ${t.side === "long" ? "long, produce" : "short, IOU crates"}`],
    ["Leverage", `×${t.leverage.toFixed(1)}`, `${boat.workers} crew · whole account`],
    ["Entry", fp(t.entryPrice), t.symbol],
    ["Mark", fp(t.markPrice), "price now"],
    ["Result", sg(t.pnlUsdc), pc(t.pnlPct), dark(t.pnlUsdc)],
    ["Time open", t.openedAt ? ago(now - t.openedAt) : "unknown", t.openedAt ? `since ${new Date(t.openedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : ""],
    ["Liquidation", t.liqPrice ? fp(t.liqPrice) : "none", away != null ? `${(away * 100).toFixed(1)}% away` : "no single price reaches it"],
    ["Danger", `${Math.round(t.danger * 100)}%`, "same thresholds as bears on land", STAGE_BG[stage]],
  ];
  return (
    <>
      <div className="flex items-baseline justify-between">
        <span className="text-[17px] font-bold">This trade</span>
        <span className="text-[11px] text-[#5b4a36]">{t.symbol} · {t.side}</span>
      </div>
      <div className="flex justify-between gap-2 border-[3px] border-[#161c2e] px-2.5 py-1.5 text-sm text-[#fff6e3]" style={{ background: STAGE_BG[stage] }}>
        <span className="font-bold">{STAGE_TEXT[stage]}</span>
        <span>{away != null ? `${(away * 100).toFixed(1)}% from liquidation` : "no liquidation price"}</span>
      </div>
      <div className="border-[3px] border-[#161c2e] bg-[#fff6e3] px-2.5 py-1.5 text-[13px] leading-snug">
        <span className="font-bold">Wind · {wx ? WIND_WORD[wx] : "unknown"}.</span>{" "}
        {reach != null ? `A normal gust right now covers ${Math.min(999, Math.round(reach * 100))}% of the way to liquidation.` : w ? "With no liquidation price, no gust reaches it." : "This market's wind is not read yet."}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {stats.map(([k, v, sub, ink]) => (
          <div key={k} className="flex min-w-0 flex-col border-[3px] border-[#161c2e] bg-[#fff6e3] px-2 py-1 leading-[1.15]">
            <span className="text-[9px] text-[#5b4a36]" style={LABEL}>
              {k}
            </span>
            <span className="truncate text-base font-bold" style={{ color: ink }}>
              {v}
            </span>
            <span className="text-[10px] text-[#5b4a36]">{sub}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-0.5 border-[3px] border-[#161c2e] bg-[#fff6e3] px-2.5 py-1.5 text-sm">
        <span className="text-[15px] font-bold">Guards</span>
        <span className="flex justify-between">
          <span>Stop loss · harpooner</span>
          <b>{t.stopPrice ? fp(t.stopPrice) : "none"}</b>
        </span>
        <span className="flex justify-between">
          <span>Take profit</span>
          <b>{t.takeProfitPrice ? fp(t.takeProfitPrice) : "none"}</b>
        </span>
      </div>
    </>
  );
}

function Record({ r }: { r: Trader | null }) {
  return (
    <div className="border-[3px] border-[#161c2e] bg-[#fff6e3]">
      <div className="flex items-baseline justify-between gap-2 border-b-[3px] border-[#161c2e] px-2.5 py-1.5">
        <span className="text-[15px] font-bold">Record</span>
        <span className="text-[11px] text-[#5b4a36]">last 10 closed · Phoenix public history</span>
      </div>
      <div className="grid grid-cols-2 border-b-[3px] border-[#161c2e]">
        <span className="flex flex-col border-r-[3px] border-[#161c2e] px-2.5 py-1">
          <span className="text-[9px] text-[#5b4a36]" style={LABEL}>
            {r && !r.pnl30dComplete ? "Latest 50 trades" : "30 days"}
          </span>
          <span className="text-base font-bold" style={{ color: r ? dark(r.pnl30dUsdc) : undefined }}>
            {r ? sg(r.pnl30dUsdc) : "…"}
          </span>
        </span>
        <span className="flex flex-col px-2.5 py-1">
          <span className="text-[9px] text-[#5b4a36]" style={LABEL}>
            Boats lost
          </span>
          <span className="text-base font-bold text-[#b3261e]">{r ? r.liquidations : "…"}</span>
        </span>
      </div>
      {!r && <p className="px-2.5 py-1.5 text-sm">Reading their past trades…</p>}
      {r && !r.last10.length && <p className="px-2.5 py-1.5 text-sm">No closed trades yet.</p>}
      {r?.last10.map((t) => (
        <div key={`${t.symbol}-${t.closedAt}`} className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-2.5 border-b-2 border-[#e6d3a6] px-2.5 py-1 text-[13px]">
          <span>
            {t.symbol} · {t.side}
          </span>
          <span className="text-[#5b4a36]">{new Date(t.closedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
          <span className="min-w-[74px] text-right font-bold" style={{ color: dark(t.pnlUsdc) }}>
            {t.liquidated ? `Lost ${fu(Math.abs(t.pnlUsdc))}` : sg(t.pnlUsdc)}
          </span>
        </div>
      ))}
    </div>
  );
}

// ---------- copy ----------

const TIP_KEY = "bazaar.seaCopyTipSeen";

/** How copying works, once per browser, until the player closes it. Read after load, so the server render never shows it. */
const tipListeners = new Set<() => void>();
let tipClosed = false; // closed this visit, even when storage is blocked
const tipSeen = () => {
  if (tipClosed) return true;
  try {
    return window.localStorage.getItem(TIP_KEY) === "1";
  } catch {
    return false;
  }
};
const onTip = (fn: () => void) => (tipListeners.add(fn), () => void tipListeners.delete(fn));

function CopyTip() {
  const open = !useSyncExternalStore(onTip, tipSeen, () => true);
  if (!open) return null;
  const close = () => {
    tipClosed = true;
    try {
      window.localStorage.setItem(TIP_KEY, "1");
    } catch {
      /* no storage: it shows again next visit */
    }
    tipListeners.forEach((fn) => fn());
  };
  return (
    <div role="note" aria-label="How copying works" className="md-panel absolute bottom-2.5 left-2.5 z-[5] flex w-[min(340px,calc(100%-20px))] flex-col gap-1.5 px-3 py-2.5 text-[13px] leading-snug">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[15px] font-bold">Copy a trader&apos;s harvest</span>
        <button className="md-btn h-9 w-9 shrink-0 font-bold" aria-label="Close" onClick={close}>
          ×
        </button>
      </div>
      <span>Tap a boat, then Copy this harvest. Your Trip panel opens on their market and side. You choose the coins, crew, bulls and bell, and you approve the trade yourself.</span>
      <span className="bg-[#161c2e] px-2.5 py-1.5 text-[#fff6e3]">Copying a trade does not copy its result. Your entry, crew, and timing are different.</span>
    </div>
  );
}

function CopyDialog({ t, onClose, onGo }: { t: OpenTrade & { authority: string }; onClose: () => void; onGo: () => void }) {
  const g = gameStore.getState();
  const has = FARM_ORDER.find((id) => g.assigned[id] === t.symbol) ?? null;
  const [farm, setFarm] = useState<FarmId | null>(has ?? FARM_ORDER.find((id) => canSwitch(g, id)) ?? null);
  const markNow = g.prices[t.symbol as keyof typeof g.prices]?.mark ?? t.markPrice;
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  const go = () => {
    worldStore.setState({ draft: { ...draftOf(t, t.stopPrice, t.takeProfitPrice), farm: farm ?? undefined } });
    track("copy_started", { mode: g.mode });
    onGo();
  };
  return (
    <>
      <div className="fixed inset-0 z-[40] bg-[rgba(22,28,46,.6)]" onClick={onClose} />
      <div role="dialog" aria-label="Copy this harvest" className="fixed left-1/2 top-1/2 z-[41] max-h-[calc(100%-24px)] w-[min(460px,calc(100%-24px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[14px] border-4 border-[#161c2e] bg-[#e6d3a6]">
        <div className="border-b-[3px] border-[#161c2e] bg-[#fff6e3] px-3 py-2.5">
          <div className="text-[22px] font-bold leading-none">
            Copy · {t.symbol} {t.side}
          </div>
          <div className="mt-1 text-[13px] text-[#5b4a36]">Only the asset and the side are copied. You set coins, crew, bulls and bell on your island.</div>
        </div>
        <div className="flex flex-col gap-3 px-3.5 pb-4 pt-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px]" style={LABEL}>
              {has ? `${t.symbol} is already on a farm` : "Which farm takes it?"}
            </span>
            {FARM_ORDER.map((id) => {
              const free = has ? id === has : canSwitch(g, id), on = farm === id;
              const note = has && id !== has ? `${g.assigned[id]} · ${t.symbol} stays on its own farm` : g.farms[id].engine?.position ? `working · ${g.assigned[id]}` : g.assigned[id] === t.symbol ? `already ${t.symbol}` : free ? `idle · switches from ${g.assigned[id]}` : `busy · ${g.assigned[id]}`;
              return (
                <button
                  key={id}
                  disabled={!free}
                  aria-pressed={on}
                  onClick={() => setFarm(id)}
                  className="flex min-h-11 items-center justify-between border-[3px] border-[#161c2e] px-2.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50"
                  style={{ background: on ? "#161c2e" : "#fff6e3", color: on ? "#fff6e3" : "#161c2e" }}
                >
                  <span>{PLACES[id].name}</span>
                  <span className="text-xs font-medium">{note}</span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-col gap-1.5 border-[3px] border-dashed border-[#161c2e] px-2.5 py-2 text-sm leading-snug">
            <span>
              They entered at {fp(t.entryPrice)}. You would enter near {fp(markNow)}, the price now.
            </span>
            <span>{t.liqPrice ? `Their liquidation price is ${fp(t.liqPrice)}. Yours depends on the crew you choose.` : "They have no single liquidation price. Yours depends on the crew you choose."}</span>
          </div>
          <div className="bg-[#161c2e] px-3 py-2.5 text-[13px] leading-snug text-[#fff6e3]">Copying a trade does not copy its result. Your entry, crew, and timing are different.</div>
          <button disabled={!farm} onClick={go} className="flex min-h-14 items-center justify-center border-[3px] border-[#161c2e] bg-[#e8730c] px-2.5 text-center text-lg font-bold text-[#fff6e3] shadow-[4px_4px_0_#161c2e] disabled:opacity-50">
            Open the Trip panel on my island
          </button>
          <span className="text-center text-xs text-[#5b4a36]">{farm ? `Opens on the ${PLACES[farm].name.toLowerCase()}, in ${g.mode === "live" ? "Live" : "Paper"}. Nothing is signed at sea.` : "Every farm is working. Pack one up first."}</span>
        </div>
      </div>
    </>
  );
}

// ---------- leaderboards ----------

function Leaderboards({ onFind }: { onFind: (a: string) => void }) {
  const [b, setB] = useState<(Boards & { seenAt: number }) | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let on = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    // The first read of the hour takes about a minute on the server: ask again until it is ready.
    const read = () =>
      getBoards().then(
        (x) => on && (x ? setB({ ...x, seenAt: Date.now() }) : (t = setTimeout(read, 8000))),
        () => on && setFailed(true),
      );
    void read();
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, []);
  const boards: [string, string, BoardRow[] | undefined, (r: BoardRow) => string, (r: BoardRow) => string][] = [
    ["Richest harvest", "7-day result in USDC · at least 3 closed trades", b?.richest, (r) => sg(r.figure), (r) => dark(r.figure)],
    ["Best return", "7-day result against the average trade's size · at least 5 trades", b?.bestReturn, (r) => pc(r.figure), (r) => dark(r.figure)],
    ["Longest safe streak", "trades in a row without a burn-down · at least 10 trades", b?.safeStreak, (r) => `${r.figure} trades`, () => "#161c2e"],
  ];
  return (
    <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-3 p-3.5">
      <div className="border-[3px] border-[#26304a] bg-[#161c2e] px-3.5 py-2.5 text-sm text-[#fff6e3]">
        Ranks traders this game has seen in the last 7 days. Past results do not predict future ones.
        {b && <span className="text-[#b8c4d6]"> · {b.traders} traders read {agoShort(Math.max(0, b.seenAt - b.readAt))}</span>}
      </div>
      {failed && <p className="md-panel p-3 text-sm">The boards could not be read right now. Try again in a minute.</p>}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-3.5">
        {boards.map(([title, sub, rows, fig, ink]) => (
          <div key={title} className="md-panel flex flex-col overflow-hidden !p-0">
            <div className="border-b-[3px] border-[#161c2e] bg-[#fff6e3] px-3 py-2.5">
              <div className="text-[20px] font-bold">{title}</div>
              <div className="text-xs text-[#5b4a36]">{sub}</div>
            </div>
            <div className="flex flex-col px-2.5 py-1">
              {!rows && !failed && <p className="py-2 text-sm">Reading the traders at sea… this can take a minute the first time each hour.</p>}
              {rows && !rows.length && <p className="py-2 text-sm">Nobody qualifies yet.</p>}
              {rows?.map((r, i) => (
                <div key={r.authority} className="grid grid-cols-[28px_minmax(0,1fr)_auto_auto] items-center gap-2 border-b-2 border-[#c9b48a] py-1.5">
                  <span className="text-[13px]" style={LABEL}>
                    {i + 1}
                  </span>
                  <span className="flex min-w-0 flex-col leading-tight">
                    <span className="text-sm font-semibold">{short(r.authority)}</span>
                    <span className="text-[11px] text-[#5b4a36]">{r.lost ? `${r.lost} burn-down${r.lost > 1 ? "s" : ""}` : "no burn-downs"}</span>
                  </span>
                  <span className="text-[15px] font-bold" style={{ color: ink(r) }}>
                    {fig(r)}
                  </span>
                  <button className="md-btn min-h-9 px-2.5 text-[13px] font-bold" onClick={() => onFind(r.authority)}>
                    Find at sea
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- favourites ----------

function Favourites({ onFind }: { onFind: (a: string) => void }) {
  const favs = useWorld((s) => s.favourites), key = favs.join();
  const [boats, setBoats] = useState<WorldBoat[] | null>(null);
  useEffect(() => {
    if (!key) return;
    let on = true;
    const read = () => getTraderBoats(key.split(",")).then((b) => on && setBoats(b), () => {});
    void read();
    const t = setInterval(() => document.hidden || void read(), 30_000);
    return () => {
      on = false;
      clearInterval(t);
    };
  }, [key]);
  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-2.5 p-3.5">
      <div className="border-[3px] border-[#26304a] bg-[#161c2e] px-3.5 py-2.5 text-sm leading-snug text-[#fff6e3]">
        Traders with a lantern are checked every 30 seconds. You get a notice when one opens a trade, closes one, or loses a boat. Nothing is ever copied automatically.
      </div>
      {!favs.length && <div className="md-panel p-4 text-[15px]">No lanterns lit yet. Tap any boat at sea and light its lantern.</div>}
      {favs.map((a) => {
        const own = boats?.filter((b) => b.authority === a) ?? [];
        return (
          <div key={a} className="md-panel flex items-center gap-3 px-2.5 py-2">
            <span className="h-[22px] w-[22px] flex-none border-[3px] border-[#161c2e]" style={{ background: HULLS[hullColour(a)] }} />
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="text-base font-bold">{short(a)}</span>
              {own.map((b) => (
                <span key={b.id} className="text-[13px] text-[#5b4a36]">
                  {b.symbol} {b.side} · {pc(b.pnlPct)} · <b style={{ color: STAGE_BG[krakenStage(b.danger)] }}>{STAGE_TEXT[krakenStage(b.danger)]}</b>
                </span>
              ))}
              {!own.length && <span className="text-[13px] text-[#5b4a36]">{boats ? "In port: no open trade on the watched markets" : "Checking…"}</span>}
            </span>
            <button className="md-btn min-h-11 px-3 text-sm font-bold" disabled={!own.length} onClick={() => onFind(a)}>
              Find at sea
            </button>
            <button className="md-btn h-11 w-11 text-lg font-bold" aria-label={`Put out the lantern on ${short(a)}`} onClick={() => worldStore.getState().toggleFavourite(a)}>
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}

// ---------- sample sea only: force what the feed would do ----------

function Debug({ fleet, id }: { fleet: Fleet; id: string }) {
  const e = fleet.get(id), [, bump] = useReducer((n: number) => n + 1, 0);
  if (!e) return null;
  const exit = (k: BoatExit) => () => (fleet.forceExit(id, k), bump());
  return (
    <div className="absolute bottom-3 left-3 z-[6] flex flex-col gap-1.5 border-[3px] border-[#f2c14e] bg-[#161c2e] p-2.5 text-xs text-[#fff6e3]">
      <b>Debug · {e.boat.symbol} · danger {e.boat.danger.toFixed(2)}</b>
      <input type="range" min={0} max={1} step={0.01} value={e.boat.danger} onChange={(v) => (fleet.setDanger(id, +v.target.value), bump())} />
      <div className="flex flex-wrap gap-1">
        <button className="md-btn px-2 py-1 font-bold" onClick={() => (fleet.toggleStop(id), bump())}>
          {e.boat.hasStop ? "Remove stop" : "Set stop"}
        </button>
        <button className="md-btn px-2 py-1 font-bold" onClick={exit("liquidated")}>
          Liquidated
        </button>
        <button className="md-btn px-2 py-1 font-bold" onClick={exit("closed")}>
          Closed
        </button>
        <button className="md-btn px-2 py-1 font-bold" onClick={exit("unknown")}>
          Unknown
        </button>
      </div>
    </div>
  );
}
