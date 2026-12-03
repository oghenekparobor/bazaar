"use client";

// The island (canvas world + camera) with its tap areas and floating labels.
// The canvas is drawn by game/island/Island; this component only owns the DOM around it.

import { useEffect, useRef } from "react";
import type { Good } from "@/engine/types";
import { FARMS, FARM_ORDER } from "@/game/farms";
import { Island, type IslandView as View } from "@/game/island/Island";
import { SPOTS, WORLD_H, WORLD_W } from "@/game/island/world";
import { gameStore, useGameStore } from "@/store/gameStore";
import { uiStore } from "@/store/uiStore";
import { fp, fu, lite, pc, dark, sg } from "./format";
import { openLoad, pickFarm } from "./actions";
import { islandRef } from "./islandRef";

const FARM_LIST = FARM_ORDER.map((g) => ({ id: FARMS[g].id, x: FARMS[g].x, y: FARMS[g].y }));

function viewOf(): View {
  const s = gameStore.getState(), u = uiStore.getState(), p = s.engine?.position;
  return {
    farms: FARM_LIST,
    position: p ? { farm: FARMS[p.good].id, leverage: p.leverage, pnl: p.unrealizedPnl, margin: p.collateralUsdc } : null,
    risk: s.farm?.flood.risk ?? 0,
    selected: u.sheet === "trade" && s.selectedGood ? FARMS[s.selectedGood].id : null,
  };
}

/** No walk to the farm on the island: the crew is there as soon as the order fills. Keep the store's phases moving. */
function useCrewTimers() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = gameStore.subscribe((s, prev) => {
      const phase = s.crew.phase;
      if (phase !== prev.crew.phase && (phase === "walking-out" || phase === "walking-home")) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => gameStore.getState().crewArrived(), phase === "walking-out" ? 500 : 900);
      }
      // A trade ended: burst over its farm.
      if (s.ending && s.ending !== prev.ending) {
        const f = FARMS[s.ending.good];
        islandRef.current?.burst(f, s.ending.reason === "liquidated" ? "flood" : s.ending.realizedPnl >= 0 ? "win" : "loss");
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

  return (
    <>
      <div ref={vp} className="absolute inset-0" style={{ touchAction: "none", cursor: "grab", background: "#47aba9" }}>
        <div ref={world} className="absolute left-0 top-0" style={{ width: WORLD_W, height: WORLD_H, transformOrigin: "0 0", willChange: "transform" }}>
          <canvas ref={canvas} width={WORLD_W} height={WORLD_H} className="absolute left-0 top-0" style={{ width: WORLD_W, height: WORLD_H, imageRendering: "pixelated" }} />
          {FARM_ORDER.map((g) => (
            <Hit key={g} x={FARMS[g].x * 4} y={FARMS[g].y * 4 + 30} w={300} h={210} title={`${FARMS[g].name} · ${g}`} onClick={tap(() => pickFarm(g))} />
          ))}
          <Hit {...SPOTS.home} title="Home · your wallet" onClick={tap(() => openLoad("out"))} />
          <Hit {...SPOTS.chest} title="Market chest · trading balance" onClick={tap(() => openLoad("in"))} />
          <Hit {...SPOTS.shop} title="Storefront · all positions" onClick={tap(() => uiStore.getState().open("shop"))} />
          <Hit {...SPOTS.tower} title="Lookout · see the whole market" onClick={tap(() => islandRef.current?.fitView(true))} />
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
  const risk = useGameStore((s) => s.farm?.flood.risk ?? 0);
  return (
    <>
      {FARM_ORDER.map((g) => (
        <PriceTag key={g} good={g} />
      ))}
      <div data-wx="82.5" data-wy="117.5" data-oy="8" data-minor="1" className={`${dot} flex flex-col items-center`} style={darkTag}>
        <span className="md-label text-[10px]">Home</span>
        <span className="text-[13px] font-semibold">{engine ? fu(engine.walletUsdc) : "—"}</span>
        <span className="text-[10px] text-[#b8c4d6]">wallet</span>
      </div>
      <div data-wx="65" data-wy="160" data-oy="8" data-minor="1" className={`${dot} flex flex-col items-center`} style={darkTag}>
        <span className="md-label text-[10px]">Chest</span>
        <span className="text-[13px] font-semibold">{engine ? fu(engine.marketUsdc) : "—"}</span>
        <span className="text-[10px] text-[#b8c4d6]">trading balance</span>
      </div>
      <div data-wx="45" data-wy="215" data-oy="8" data-minor="1" className={`${dot} md-label text-[10px]`} style={{ ...darkTag, padding: "2px 7px" }}>
        Lookout
      </div>
      <div data-wx="456" data-wy="32" data-oy="14" data-minor="1" className={`${dot} flex flex-col items-center`} style={{ background: "#1f5f7a", color: "#e6f6fb", padding: "3px 7px" }}>
        <span className="md-label text-[10px]">Flood edge</span>
        <span className="text-[11px]">{p ? (p.liqPrice > 0 ? `${risk > 0 ? "rising" : "calm"} · liquidation ${fp(p.liqPrice)}` : "calm · no liquidation") : "calm · liquidation zone"}</span>
      </div>
      <div data-wx="240" data-wy="260" data-oy="-196" data-anchor="bottom" className={`${dot} flex flex-col items-center`} style={{ ...darkTag, padding: "3px 8px", border: "2px solid #e8730c" }}>
        <span className="md-label text-[10px]">Storefront</span>
        <span className="whitespace-nowrap text-sm font-bold" style={{ color: p ? lite(p.unrealizedPnl) : "#fff6e3" }}>
          {p ? `${sg(p.unrealizedPnl)} USDC` : "No goods yet"}
        </span>
        <span className="whitespace-nowrap text-[10px] text-[#b8c4d6]">{p ? "1 farm supplying · profit / loss" : "start a harvest to stock it"}</span>
      </div>
      {p && (
        <div data-wx={FARMS[p.good].x} data-wy={FARMS[p.good].y} data-oy="-120" data-anchor="bottom" className={`${dot} flex flex-col items-center gap-0.5`}>
          <div
            className="whitespace-nowrap text-xl font-bold leading-none"
            style={{
              color: lite(p.unrealizedPnl),
              textShadow: "3px 0 #161c2e,-3px 0 #161c2e,0 3px #161c2e,0 -3px #161c2e,3px 3px #161c2e,-3px -3px #161c2e,3px -3px #161c2e,-3px 3px #161c2e",
            }}
          >
            {sg(p.unrealizedPnl)} USDC
          </div>
          <div className="md-label whitespace-nowrap text-[9px]" style={{ background: "#161c2e", color: "#fff6e3", padding: "1px 5px" }}>
            {FARMS[p.good].produce} · profit / loss
          </div>
        </div>
      )}
    </>
  );
}

function PriceTag({ good }: { good: Good }) {
  const tick = useGameStore((s) => s.prices[good]);
  const f = FARMS[good];
  return (
    <div data-wx={f.x} data-wy={f.y} data-oy="110" className={`${dot} md-panel flex min-w-[78px] flex-col items-center`} style={{ padding: "3px 8px 4px" }}>
      <div className="md-label whitespace-nowrap text-[10px] uppercase text-[#5b4a36]">
        {f.name} · {good}
      </div>
      <div className="text-lg font-bold leading-tight">{tick ? fp(tick.mark) : "…"}</div>
      <div className="text-xs font-semibold" style={{ color: dark(tick?.change60s ?? 0) }}>
        {tick ? `${pc(tick.change60s)} · 60s` : " "}
      </div>
    </div>
  );
}
