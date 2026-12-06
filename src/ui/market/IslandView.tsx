"use client";

// The island (canvas world + camera) with its tap areas and floating labels.
// The canvas is drawn by game/island/Island; this component only owns the DOM around it.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { hoursOf } from "@/engine/markets";
import type { FarmId, Good, Position } from "@/engine/types";
import { crowdOf } from "@/engine/volatility";
import { FARM_ORDER, PLACES, farmIdOf } from "@/game/farms";
import { RIVALS, crewForLeverage } from "@/game/mapping";
import { Island, islandProgress, onIslandProgress, type IslandFarm, type IslandView as View } from "@/game/island/Island";
import { GATE, MOORING, SPOTS, WORLD_H, WORLD_W } from "@/game/island/world";
import { burstOf, focusGood, gameStore, levelOf, marketOf, useGameStore, windOf, type GameStore } from "@/store/gameStore";
import { uiStore } from "@/store/uiStore";
import { dur, fp, fu, lite, pc, dark, sg } from "./format";
import { openLoad, openPicker, pickFarm } from "./actions";
import { CLASS_NAME, FarmRows, useNow } from "./farms";
import { islandRef } from "./islandRef";
import { preloadSea } from "@/game/sea/images";

const rivals = (s: GameStore, g: Good) => {
  const r = s.rates[g], c = r && crowdOf(r.funding, r.intervalSec);
  return c?.side ? { side: c.side, n: RIVALS[c.level] } : null;
};

const shield = (p: Position) => {
  if (p.takeProfitPrice == null) return null;
  const span = p.takeProfitPrice - p.entryPrice;
  return span ? Math.max(0, Math.min(1, (p.markPrice - p.entryPrice) / span)) : 0;
};

function farmView(s: GameStore, id: FarmId): IslandFarm {
  const { x, y, colour } = PLACES[id], good = s.assigned[id], t = s.farms[id], e = t.engine, p = e?.position, fill = e?.lastFill;
  const crew = (lev: number) => crewForLeverage(lev, s.maxLeverage[good]);
  return {
    id, x, y, colour,
    ticker: good,
    closed: !hoursOf(marketOf(s, good), Date.now()).open,
    position: p
      ? {
          crew: crew(p.leverage),
          pnl: p.netPnl,
          margin: p.collateralUsdc + p.addedMarginUsdc,
          side: p.side,
          danger: t.farm?.danger.value ?? 0,
          stop: t.farm?.danger.stop ?? null,
          shield: shield(p),
          addedMargin: p.addedMarginUsdc,
          funding: p.fundingPaid,
        }
      : null,
    liquidity: levelOf(s, good),
    wind: windOf(s, good),
    rivals: rivals(s, good),
    ash: t.ending?.reason === "liquidated",
    opening: t.opening ? { crew: crew(t.opening.leverage), at: t.opening.at } : null,
    lastFill: fill ? { kind: fill.kind, fee: fill.feeUsdc, builder: fill.builderFeeUsdc, slip: fill.slippageUsdc, bps: fill.slippageBps, estimate: fill.isEstimate, maker: fill.liquidity === "maker", at: fill.at } : null,
    rentVisit: e?.rent?.lastVisit ? { amount: e.rent.lastVisit.amountUsdc, at: e.rent.lastVisit.at } : null,
    lastClose: e?.lastClose && t.ending ? { reason: e.lastClose.reason, win: t.ending.net >= 0, funding: e.lastClose.fundingPaid, at: e.lastClose.at } : null,
  };
}

function viewOf(): View {
  const s = gameStore.getState(), focus = focusGood(s), burst = focus ? burstOf(s, focus) : null;
  return {
    farms: FARM_ORDER.map((id) => farmView(s, id)),
    focus: farmIdOf(s.assigned, focus),
    stampede: burst ? { up: burst.direction === "up", since: burst.since } : null,
    selected: uiStore.getState().sheet === "trade" ? farmIdOf(s.assigned, s.selectedGood) : null,
  };
}

/** After a close the crew walks home through the toll gate on the island; the summary waits for it. */
function useCrewTimers() {
  useEffect(() => {
    const timers: Partial<Record<FarmId, ReturnType<typeof setTimeout>>> = {};
    const off = gameStore.subscribe((s, prev) => {
      for (const id of FARM_ORDER) {
        const t = s.farms[id];
        if (t.crew.phase !== "walking-home" || prev.farms[id].crew.phase === "walking-home") continue;
        clearTimeout(timers[id]);
        timers[id] = setTimeout(() => gameStore.getState().crewArrived(id), t.ending?.reason === "liquidated" ? 4600 : 4200);
      }
    });
    return () => {
      off();
      Object.values(timers).forEach(clearTimeout);
    };
  }, []);
}

export function IslandView() {
  const vp = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  useCrewTimers();

  useEffect(() => {
    const isl = new Island(vp.current!, world.current!, canvas.current!, overlay.current!, viewOf);
    islandRef.current = isl;
    // Once the island is up and the page is quiet, fetch the open sea's pictures, so setting sail draws at once.
    const idle = window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 2500));
    const cancelIdle = window.cancelIdleCallback ?? window.clearTimeout;
    const wait = idle(() => preloadSea());
    return () => {
      cancelIdle(wait);
      isl.dispose();
      islandRef.current = null;
    };
  }, []);

  const router = useRouter();
  const tap = (fn: () => void) => () => {
    if (!islandRef.current?.wasDrag()) fn();
  };

  // One short shake when a stampede starts.
  const shaking = useGameStore((s) => {
    const g = focusGood(s);
    return g ? (burstOf(s, g)?.since ?? 0) : 0;
  });
  useEffect(() => {
    if (!shaking || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    vp.current?.animate([0, 7, -6, 5, -4, 3, 0].map((x) => ({ transform: `translate(${x}px, ${-x / 2}px)` })), { duration: 1000 });
  }, [shaking]);

  return (
    <>
      <div ref={vp} className="absolute inset-0" style={{ touchAction: "none", cursor: "grab", background: "#47aba9" }}>
        <div ref={world} className="absolute left-0 top-0" style={{ width: WORLD_W, height: WORLD_H, transformOrigin: "0 0", willChange: "transform" }}>
          <canvas ref={canvas} width={WORLD_W} height={WORLD_H} className="absolute left-0 top-0" style={{ width: WORLD_W, height: WORLD_H, imageRendering: "pixelated" }} />
          {FARM_ORDER.map((id) => (
            <Hit key={id} x={PLACES[id].x * 4} y={PLACES[id].y * 4 + 30} w={300} h={210} title={PLACES[id].name} onClick={tap(() => pickFarm(id))} />
          ))}
          <Hit x={MOORING[0]} y={MOORING[1] + 20} w={200} h={170} title="Your ship · set sail to the open sea" onClick={tap(() => router.push("/world"))} />
          <Hit {...SPOTS.hall} title="Town hall · all your records" onClick={tap(() => uiStore.setState({ hall: true, sheet: null }))} />
          <Hit {...SPOTS.home} title="Home · your wallet" onClick={tap(() => openLoad("out"))} />
          <Hit {...SPOTS.chest} title="Market chest · trading balance" onClick={tap(() => openLoad("in"))} />
          <Hit {...SPOTS.shop} title="Storefront · all positions" onClick={tap(() => uiStore.getState().open("shop"))} />
          <Hit x={GATE[0] + 40} y={GATE[1] + 10} w={190} h={170} title="Troll · what he collects" onClick={tap(() => uiStore.getState().open("toll"))} />
          <Hit {...SPOTS.tower} title="Lookout · price charts" onClick={tap(() => gameStore.getState().setWatchtower(true))} />
        </div>
      </div>
      <div ref={overlay} className="pointer-events-none absolute inset-0 overflow-hidden">
        <Labels />
      </div>
      <FarmRows />
      <Preloader />
    </>
  );
}

/**
 * Covers the island until its first full frame is on screen, so the player never sees bare water or labels with no
 * land under them. Sent in the page's HTML, so it shows before any code runs. Once the island has been drawn it is
 * kept for the life of the page, and coming back to it shows no preloader at all.
 */
/** The island's own 8-frame boat sprite, rocking. In the component so it works before any stylesheet has loaded. */
const BOAT_CSS = `.island-boat{background:url(/assets/ts/boat.webp) 0 0/800% 100% no-repeat;image-rendering:pixelated;animation:island-boat 1.2s steps(8) infinite}
@keyframes island-boat{to{background-position:114.2857% 0}}
@media (prefers-reduced-motion:reduce){.island-boat{animation:none}}`;

function Preloader() {
  const p = useSyncExternalStore(onIslandProgress, islandProgress, () => 0);
  const [gone, setGone] = useState(() => islandProgress() >= 1);
  // Never in the way for long: if the island cannot be drawn (a sprite server down, say), the game still shows.
  useEffect(() => {
    const t = setTimeout(() => setGone(true), 10_000);
    return () => clearTimeout(t);
  }, []);
  if (gone) return null;
  const done = p >= 1;
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy={!done}
      onTransitionEnd={() => done && setGone(true)}
      className="md fixed inset-0 z-[40] flex items-center justify-center transition-opacity duration-300"
      style={{ opacity: done ? 0 : 1, pointerEvents: done ? "none" : "auto", background: "#47aba9 url(/assets/ts/wbg.webp) repeat", imageRendering: "pixelated" }}
    >
      <div className="md-panel flex w-[min(300px,calc(100%-48px))] flex-col items-center gap-2 px-5 pb-4 pt-2">
        <style>{BOAT_CSS}</style>
        <div className="island-boat h-[96px] w-[96px]" aria-hidden />
        <div className="text-[17px] font-bold">Rowing to your island…</div>
        <div className="h-4 w-full border-[3px] border-[#161c2e] bg-[#f4e6bf]">
          <div className="h-full bg-[#e0c46a] transition-[width] duration-200" style={{ width: `${Math.round(p * 100)}%`, boxShadow: "inset 0 -3px 0 #c49a3c" }} />
        </div>
      </div>
    </div>
  );
}

function Hit({ x, y, w, h, title, onClick }: { x: number; y: number; w: number; h: number; title: string; onClick: () => void }) {
  return <div data-hit="1" data-hx={x} data-hy={y} title={title} onClick={onClick} className="absolute cursor-pointer" style={{ width: w, height: h }} />;
}

const dot = "absolute left-0 top-0";
const darkTag = { background: "#161c2e", color: "#fff6e3", padding: "3px 7px" } as const;

function Labels() {
  const engine = useGameStore((s) => s.engine);
  const minor = (wx: number, wy: number, title: string, sub: string) => (
    <div data-wx={wx} data-wy={wy} data-oy="8" data-minor="1" className={`${dot} flex flex-col items-center`} style={darkTag}>
      <span className="md-label text-[11px]">{title}</span>
      <span className="text-[11px] text-[#b8c4d6]">{sub}</span>
    </div>
  );
  return (
    <>
      {FARM_ORDER.map((id) => (
        <Sign key={id} id={id} />
      ))}
      <div data-wx="-120" data-wy="155" data-oy="8" data-minor="1" className={`${dot} flex flex-col items-center`} style={darkTag}>
        <span className="md-label text-[11px]">Home</span>
        <span className="text-[13px] font-semibold">{engine ? fu(engine.walletUsdc) : "—"}</span>
        <span className="text-[11px] text-[#b8c4d6]">wallet</span>
      </div>
      <div data-wx="-140" data-wy="182.5" data-oy="8" data-minor="1" className={`${dot} flex flex-col items-center`} style={darkTag}>
        <span className="md-label text-[11px]">Chest</span>
        <span className="text-[13px] font-semibold">{engine ? fu(engine.marketUsdc) : "—"}</span>
        <span className="text-[11px] text-[#b8c4d6]">trading balance</span>
      </div>
      <button
        data-wx="-216"
        data-wy="110"
        data-oy="8"
        className={`${dot} pointer-events-auto flex cursor-pointer flex-col items-center leading-tight`}
        style={{ background: "#f2c14e", color: "#161c2e", border: "3px solid #161c2e", padding: "4px 12px" }}
        onClick={() => uiStore.setState({ hall: true, sheet: null })}
      >
        <span className="md-label text-[12px]">Town hall</span>
        <span className="whitespace-nowrap text-[11px]">all your records</span>
      </button>
      <button
        data-wx="-160"
        data-wy="215"
        data-oy="8"
        className={`${dot} pointer-events-auto flex cursor-pointer flex-col items-center`}
        style={darkTag}
        onClick={() => gameStore.getState().setWatchtower(true)}
      >
        <span className="md-label text-[11px]">Lookout</span>
        <span className="whitespace-nowrap text-[11px]">tap for price charts</span>
      </button>
      {/* The jetty's sign (SPEC-UPDATE-3.md): the way out to the open sea. */}
      <Link
        href="/world"
        data-wx="-117.5"
        data-wy="345"
        data-oy="14"
        className={`${dot} pointer-events-auto flex flex-col items-center leading-tight`}
        style={{ background: "#7a5230", color: "#fff6e3", border: "3px solid #2a2018", padding: "4px 10px" }}
      >
        <span className="md-label text-[12px]">⚓ Set sail →</span>
        <span className="whitespace-nowrap text-[11px]">real traders at sea</span>
      </Link>
      {minor(-22, 268, "Troll's cave", "toll keeper · fees")}
      {minor(405, -70, "Bear den · hills", "danger comes from here")}
      {minor(-15, 172.5, "Toll gate", "trading fee")}
      {FARM_ORDER.map((id) => (
        <Result key={id} id={id} />
      ))}
    </>
  );
}

/** A working farm's result, floating over it. */
function Result({ id }: { id: FarmId }) {
  const net = useGameStore((s) => s.farms[id].engine?.position?.netPnl), good = useGameStore((s) => s.assigned[id]);
  if (net == null) return null;
  return (
    <div data-wx={PLACES[id].x} data-wy={PLACES[id].y} data-oy="-120" data-anchor="bottom" className={`${dot} flex flex-col items-center gap-0.5`}>
      <div
        className="whitespace-nowrap text-xl font-bold leading-none"
        style={{ color: lite(net), textShadow: "3px 0 #161c2e,-3px 0 #161c2e,0 3px #161c2e,0 -3px #161c2e,3px 3px #161c2e,-3px -3px #161c2e,3px -3px #161c2e,-3px 3px #161c2e" }}
      >
        {sg(net)} USDC
      </div>
      <div className="md-label whitespace-nowrap text-[11px]" style={{ background: "#161c2e", color: "#fff6e3", padding: "1px 5px" }}>
        {good} · profit / loss
      </div>
    </div>
  );
}

/** The farm's signboard: which market is behind it, its price, and the way to change it. */
function Sign({ id }: { id: FarmId }) {
  const good = useGameStore((s) => s.assigned[id]);
  const tick = useGameStore((s) => s.prices[good]);
  const market = useGameStore((s) => marketOf(s, good));
  // A farm with a trade running, or one being opened, keeps its market: no Change button.
  const active = useGameStore((s) => !!(s.farms[id].engine?.position || s.farms[id].opening));
  const now = useNow(30_000), hours = hoursOf(now ? market : undefined, now), f = PLACES[id];
  return (
    <div data-wx={f.x} data-wy={f.y} data-ox="-140" data-oy="-150" data-anchor="bottom" className={`${dot} md-panel flex min-w-[128px] flex-col items-stretch gap-0.5`} style={{ padding: "4px 8px 6px" }}>
      <div className="flex items-center justify-between gap-1.5">
        <span className="md-label whitespace-nowrap text-[10px] uppercase text-[#5b4a36]">{f.name}</span>
        {market && <span className="whitespace-nowrap bg-[#161c2e] px-1 text-[10px] font-semibold text-[#fff6e3]">{CLASS_NAME[market.assetClass]}</span>}
      </div>
      <div className="whitespace-nowrap text-center text-2xl font-bold leading-none">{good}</div>
      <div className="flex items-baseline justify-center gap-1.5 whitespace-nowrap">
        <span className="text-[15px] font-bold">{tick ? fp(tick.mark) : "…"}</span>
        <span className="text-xs font-semibold" style={{ color: dark(tick?.change60s ?? 0) }}>{tick ? pc(tick.change60s) : ""}</span>
      </div>
      {!hours.open && (
        <div className="whitespace-nowrap bg-[#161c2e] px-1.5 py-0.5 text-center text-[11px] font-semibold text-[#f2c14e]" title="Prices are held within a set range until the market reopens">
          Closed{hours.next ? ` · reopens in ${dur(hours.next - now)}` : ""}
        </div>
      )}
      {!active && (
        <button className="pointer-events-auto mt-0.5 min-h-7 self-center rounded-[7px] border-2 border-[#161c2e] bg-[#8cc3c4] px-3 text-xs font-bold active:translate-y-0.5" aria-label={`Change the ${f.name.toLowerCase()}'s market`} onClick={() => openPicker(id)}>
          Change
        </button>
      )}
    </div>
  );
}
