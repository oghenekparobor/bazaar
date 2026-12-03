"use client";

// The island (canvas world + camera) with its tap areas and floating labels.
// The canvas is drawn by game/island/Island; this component only owns the DOM around it.

import Link from "next/link";
import { useEffect, useRef } from "react";
import type { Good } from "@/engine/types";
import { crowdOf } from "@/engine/volatility";
import { FARMS, FARM_ORDER } from "@/game/farms";
import { RIVALS } from "@/game/mapping";
import { Island, type IslandView as View } from "@/game/island/Island";
import { GATE, SPOTS, WORLD_H, WORLD_W } from "@/game/island/world";
import { burstOf, focusGood, gameStore, levelOf, useGameStore, windOf, type GameStore } from "@/store/gameStore";
import { uiStore } from "@/store/uiStore";
import { fp, fu, lite, pc, dark, sg } from "./format";
import { openLoad, pickFarm } from "./actions";
import { islandRef } from "./islandRef";

const FARM_LIST = FARM_ORDER.map((g) => ({ id: FARMS[g].id, x: FARMS[g].x, y: FARMS[g].y, colour: FARMS[g].colour }));

const rivals = (s: GameStore, g: Good) => {
  const r = s.rates[g], c = r && crowdOf(r.funding, r.intervalSec);
  return c?.side ? { side: c.side, n: RIVALS[c.level] } : null;
};

function viewOf(): View {
  const s = gameStore.getState(), u = uiStore.getState(), e = s.engine, p = e?.position;
  const shield = (pp: NonNullable<typeof p>) => {
    if (pp.takeProfitPrice == null) return null;
    const span = pp.takeProfitPrice - pp.entryPrice;
    return span ? Math.max(0, Math.min(1, (pp.markPrice - pp.entryPrice) / span)) : 0;
  };
  const fill = e?.lastFill, focus = focusGood(s), burst = focus ? burstOf(s, focus) : null;
  return {
    farms: FARM_LIST,
    position: p
      ? {
          farm: FARMS[p.good].id,
          leverage: p.leverage,
          pnl: p.netPnl,
          margin: p.collateralUsdc + p.addedMarginUsdc,
          side: p.side,
          danger: s.farm?.danger.value ?? 0,
          stop: s.farm?.danger.stop ?? null,
          shield: shield(p),
          addedMargin: p.addedMarginUsdc,
          funding: p.fundingPaid,
        }
      : null,
    liquidity: { gold: levelOf(s, "SOL"), lumber: levelOf(s, "BTC"), meat: levelOf(s, "ETH") },
    wind: { gold: windOf(s, "SOL"), lumber: windOf(s, "BTC"), meat: windOf(s, "ETH") },
    rivals: { gold: rivals(s, "SOL"), lumber: rivals(s, "BTC"), meat: rivals(s, "ETH") },
    focus: focus ? FARMS[focus].id : null,
    stampede: burst ? { up: burst.direction === "up", since: burst.since } : null,
    ash: s.ending?.reason === "liquidated" ? FARMS[s.ending.good].id : null,
    selected: u.sheet === "trade" && s.selectedGood ? FARMS[s.selectedGood].id : null,
    opening: s.opening ? { farm: FARMS[s.opening.good].id, leverage: s.opening.leverage, at: s.opening.at } : null,
    lastFill: fill ? { farm: FARMS[fill.good].id, kind: fill.kind, fee: fill.feeUsdc, builder: fill.builderFeeUsdc, slip: fill.slippageUsdc, bps: fill.slippageBps, estimate: fill.isEstimate, at: fill.at } : null,
    rentVisit: e?.rent?.lastVisit ? { amount: e.rent.lastVisit.amountUsdc, at: e.rent.lastVisit.at } : null,
    lastClose:
      e?.lastClose && s.ending
        ? { farm: FARMS[s.ending.good].id, reason: e.lastClose.reason, win: s.ending.net >= 0, funding: e.lastClose.fundingPaid, at: e.lastClose.at }
        : null,
  };
}

/** After a close the crew walks home through the toll gate on the island; the summary waits for it. */
function useCrewTimers() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = gameStore.subscribe((s, prev) => {
      if (s.crew.phase === "walking-home" && prev.crew.phase !== "walking-home") {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => gameStore.getState().crewArrived(), s.ending?.reason === "liquidated" ? 4600 : 4200);
      }
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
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
    return () => {
      isl.dispose();
      islandRef.current = null;
    };
  }, []);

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
          {FARM_ORDER.map((g) => (
            <Hit key={g} x={FARMS[g].x * 4} y={FARMS[g].y * 4 + 30} w={300} h={210} title={`${FARMS[g].name} · ${g}`} onClick={tap(() => pickFarm(g))} />
          ))}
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
    </>
  );
}

function Hit({ x, y, w, h, title, onClick }: { x: number; y: number; w: number; h: number; title: string; onClick: () => void }) {
  return <div data-hit="1" data-hx={x} data-hy={y} title={title} onClick={onClick} className="absolute cursor-pointer" style={{ width: w, height: h }} />;
}

const dot = "absolute left-0 top-0";
const darkTag = { background: "#161c2e", color: "#fff6e3", padding: "3px 7px" } as const;

function Labels() {
  const engine = useGameStore((s) => s.engine);
  const p = engine?.position ?? null;
  const minor = (wx: number, wy: number, title: string, sub: string) => (
    <div data-wx={wx} data-wy={wy} data-oy="8" data-minor="1" className={`${dot} flex flex-col items-center`} style={darkTag}>
      <span className="md-label text-[11px]">{title}</span>
      <span className="text-[11px] text-[#b8c4d6]">{sub}</span>
    </div>
  );
  return (
    <>
      {FARM_ORDER.map((g) => (
        <PriceTag key={g} good={g} />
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
      <Link
        href="/world"
        data-wx="-195"
        data-wy="200"
        data-oy="110"
        className={`${dot} pointer-events-auto flex flex-col items-center leading-tight`}
        style={{ background: "#7a5230", color: "#fff6e3", border: "3px solid #2a2018", padding: "4px 10px" }}
      >
        <span className="md-label text-[12px]">The World →</span>
        <span className="whitespace-nowrap text-[11px]">visit real traders</span>
      </Link>
      {minor(-22, 268, "Troll's cave", "toll keeper · fees")}
      {minor(405, -70, "Bear den · hills", "danger comes from here")}
      {minor(-15, 172.5, "Toll gate", "trading fee")}
      <div data-wx="240" data-wy="260" data-oy="-196" data-anchor="bottom" className={`${dot} flex flex-col items-center`} style={{ ...darkTag, padding: "3px 8px", border: "2px solid #e8730c" }}>
        <span className="md-label text-[11px]">Storefront</span>
        <span className="whitespace-nowrap text-sm font-bold" style={{ color: p ? lite(p.netPnl) : "#fff6e3" }}>
          {p ? `${sg(p.netPnl)} USDC` : "No goods yet"}
        </span>
        <span className="whitespace-nowrap text-[11px] text-[#b8c4d6]">{p ? "1 farm supplying · net after costs" : "start a harvest to stock it"}</span>
      </div>
      {p && (
        <div data-wx={FARMS[p.good].x} data-wy={FARMS[p.good].y} data-oy="-120" data-anchor="bottom" className={`${dot} flex flex-col items-center gap-0.5`}>
          <div
            className="whitespace-nowrap text-xl font-bold leading-none"
            style={{
              color: lite(p.netPnl),
              textShadow: "3px 0 #161c2e,-3px 0 #161c2e,0 3px #161c2e,0 -3px #161c2e,3px 3px #161c2e,-3px -3px #161c2e,3px -3px #161c2e,-3px 3px #161c2e",
            }}
          >
            {sg(p.netPnl)} USDC
          </div>
          <div className="md-label whitespace-nowrap text-[11px]" style={{ background: "#161c2e", color: "#fff6e3", padding: "1px 5px" }}>
            {FARMS[p.good].produce} · net after costs
          </div>
        </div>
      )}
    </>
  );
}

const big = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);

function PriceTag({ good }: { good: Good }) {
  const tick = useGameStore((s) => s.prices[good]);
  const oi = useGameStore((s) => s.rates[good]?.openInterest ?? 0);
  const f = FARMS[good];
  return (
    <div data-wx={f.x} data-wy={f.y} data-oy="110" className={`${dot} md-panel flex min-w-[78px] flex-col items-center`} style={{ padding: "3px 8px 4px" }}>
      <div className="md-label whitespace-nowrap text-[11px] uppercase text-[#5b4a36]">
        {f.name} · {good}
      </div>
      <div className="text-lg font-bold leading-tight">{tick ? fp(tick.mark) : "…"}</div>
      <div className="text-xs font-semibold" style={{ color: dark(tick?.change60s ?? 0) }}>
        {tick ? `${pc(tick.change60s)} · 60s` : " "}
      </div>
      {tick && oi > 0 && <div className="whitespace-nowrap text-[11px] text-[#5b4a36]">Market size: {big(oi * tick.mark)}</div>}
    </div>
  );
}
