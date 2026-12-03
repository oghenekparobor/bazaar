"use client";

// Bottom HUD (Market Day v13, layout A "Ledger"): the open trade's numbers (net after costs, rent, danger)
// with Station bulls, Shield, Build fence and Pack up; with no trade, the "Pick a farm" board.

import { useEffect, useState, type ReactNode } from "react";
import { opposite } from "@/engine/math";
import { sumParts } from "@/engine/resize";
import { FARMS, FARM_ORDER } from "@/game/farms";
import { defenderOf, herd, stageText } from "@/game/mapping";
import { gameStore, useGameStore } from "@/store/gameStore";
import { uiStore, useUi } from "@/store/uiStore";
import { useWorld } from "@/store/worldStore";
import { openGuard, pickFarm } from "./actions";
import { Chevron, useNarrow } from "./Chrome";
import { dark, fa, fp, fu, lite, pc, sg, sgs, short } from "./format";
import { useRainLine } from "./liquidity";
import { crowdReason, useWindLine } from "./weather";

/** Clock for countdowns (the rent collector's next visit). */
function useNow(ms = 1000) {
  const [now, setNow] = useState(0); // set in the effect: Date.now() during render is not allowed in a prerender
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function usePositionView() {
  const engine = useGameStore((s) => s.engine);
  const now = useNow();
  const danger = useGameStore((s) => s.farm?.danger.value ?? 0);
  const phase = useGameStore((s) => s.crew.phase);
  const p = engine?.position;
  const rain = useRainLine(p?.good, p ? opposite(p.side) : "long", p?.size ?? 0, true);
  const wind = useWindLine(p?.good, p?.markPrice, p && p.liqPrice > 0 ? p.liqPrice : null);
  const rate = useGameStore((s) => (p ? s.rates[p.good] : undefined));
  if (!engine || !p) return null;
  const f = FARMS[p.good], who = herd(defenderOf(p.side)), liq = p.liqPrice > 0;
  return {
    p,
    f,
    crates: p.side === "long" ? "Full" : "Empty",
    load: `${fu(p.collateralUsdc)} × ${p.leverage}`,
    pnl: `${sg(p.netPnl)} USDC`,
    pnlPct: pc(p.netPnl / (p.collateralUsdc + p.addedMarginUsdc)),
    price: `price ${sg(p.unrealizedPnl)}`,
    tolls: `tolls ${sgs(-p.feesPaid)}`,
    tollParts: `exchange ${fa(p.feesPaid - (p.builderFeesPaid ?? 0))}, Bazaar ${fa(p.builderFeesPaid ?? 0)}`,
    rentSoFar: `rent ${sgs(-p.fundingPaid)}`,
    rent: rentLine(engine.rent?.perHourUsdc ?? 0, engine.rent?.isEstimate ?? false),
    rentSub: [rate && crowdReason(p.side, rate.funding, rate.intervalSec), engine.rent && now ? `next visit ${mmss(engine.rent.nextVisitAt - now)}` : ""].filter(Boolean).join(" · "),
    rain,
    wind,
    fence: p.addedMarginUsdc > 0 ? `${fu(p.addedMarginUsdc)} added` : "add margin",
    danger: liq ? `${stageText(p.side, danger)}, ${Math.round(danger * 100)}% of the way to burn-down` : "No burn-down price",
    burn: liq ? `Farm burns down at ${fp(p.liqPrice)}` : "Safe at ×1 long",
    riskW: `${Math.round(Math.max(3, danger * 100))}%`,
    riskColor: danger >= 0.75 ? "#ff6b5c" : danger >= 0.5 ? "#f08a3c" : danger >= 0.25 ? "#f2c14e" : "#7fd88f",
    who,
    guarded: p.stopPrice != null,
    guards: p.stopPrice != null ? `${who} on guard at ${fp(p.stopPrice)}` : `No ${who.toLowerCase()} on guard`,
    stop: p.stopPrice != null ? fp(p.stopPrice) : "none",
    shield: p.takeProfitPrice != null ? fp(p.takeProfitPrice) : "not set",
    parts: p.partsClosed?.length ? `${fu(sumParts(p.partsClosed).back)} sent home` : "add or reduce",
    locked: phase !== "at-farm" || !!engine.busy,
  };
}

/** "paying 0.0042/h", "earning 0.01/h" (a rebate), "~" when estimated. */
const rentLine = (perHour: number, est: boolean) =>
  Math.abs(perHour) < 0.00005 ? "no rent" : `${perHour >= 0 ? "paying" : "earning"} ${est ? "~" : ""}${fa(perHour)}/h`;

const label = "md-label text-[11px] text-[#b8c4d6]";
const sub = "text-[12px] text-[#a3afc4]";

export function BottomHud() {
  const v = usePositionView();
  const narrow = useNarrow();
  const hasEngine = useGameStore((s) => !!s.engine);
  if (!v) return hasEngine ? <FarmBoard /> : null;
  return narrow ? <LedgerNarrow v={v} /> : <LedgerWide v={v} />;
}

type V = NonNullable<ReturnType<typeof usePositionView>>;

/** brief: phones, folded. The total already shows the result, so the tab says what the trade is. */
function Tabs({ v, brief, icon, children }: { v: V; brief?: boolean; icon?: boolean; children?: ReactNode }) {
  const from = useWorld((s) => s.copiedFrom);
  return (
    <>
      <div className="flex min-h-11 flex-none items-center gap-2 px-3 py-1" style={{ background: "#f4ead0", color: "#161c2e" }}>
        <span className="h-2.5 w-2.5 flex-none border-2 border-[#161c2e]" style={{ background: v.f.colour }} />
        <span className="flex flex-col items-start leading-tight">
          <span className="whitespace-nowrap text-sm font-bold">
            {v.f.produce} · {v.p.good}
          </span>
          <span className="whitespace-nowrap text-xs font-semibold" style={brief ? undefined : { color: dark(v.p.netPnl) }}>
            {brief ? `${v.p.side} ×${v.p.leverage}` : v.pnl}
          </span>
        </span>
      </div>
      <button
        className={`md-btn flex min-h-11 flex-none items-center justify-center text-sm font-bold ${icon ? "w-11" : "px-3"}`}
        aria-label="Price chart"
        onClick={() => gameStore.getState().setWatchtower(true, v.p.good)}
      >
        {icon ? (
          <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
            <path d="M4 3h2v3h2v8H6v3H4v-3H2V6h2zM14 2h2v2h2v7h-2v4h-2v-4h-2V4h2z" />
          </svg>
        ) : (
          "Chart"
        )}
      </button>
      {!brief && from && from.good === v.p.good && from.side === v.p.side && <span className="whitespace-nowrap px-1 text-xs text-[#f2c14e]">Copied from {short(from.authority)}</span>}
      {children}
      <button
        onClick={() => uiStore.getState().open("shop")}
        className="ml-auto flex min-h-11 flex-none flex-col items-end justify-center px-2.5 py-1 leading-tight text-[#fff6e3]"
      >
        <span className="md-label whitespace-nowrap text-[11px] text-[#b8c4d6]">Storefront total</span>
        <span className="whitespace-nowrap text-[15px] font-bold" style={{ color: lite(v.p.netPnl) }}>
          {v.pnl}
        </span>
      </button>
    </>
  );
}

function GuardButtons({ v, className }: { v: V; className: string }) {
  return (
    <>
      <button className={`md-btn ${className}`} disabled={v.locked} onClick={() => openGuard("stop")}>
        <span className="whitespace-nowrap text-sm font-bold">Station {v.who.toLowerCase()}</span>
        <span className="text-[12px]">{v.stop}</span>
        <span className="text-[11px] opacity-75">stop-loss</span>
      </button>
      <button className={`md-btn ${className}`} disabled={v.locked} onClick={() => openGuard("tp")}>
        <span className="text-sm font-bold">Shield</span>
        <span className="text-[12px]">{v.shield}</span>
        <span className="text-[11px] opacity-75">take-profit</span>
      </button>
      <button className={`md-btn ${className}`} disabled={v.locked} onClick={() => openGuard("fence")}>
        <span className="whitespace-nowrap text-sm font-bold">Build fence</span>
        <span className="text-[12px]">{v.fence}</span>
        <span className="text-[11px] opacity-75">margin</span>
      </button>
      <button className={`md-btn ${className}`} disabled={v.locked} onClick={() => openGuard("crew")}>
        <span className="text-sm font-bold">Crew</span>
        <span className="text-[12px]">{v.parts}</span>
        <span className="text-[11px] opacity-75">position size</span>
      </button>
    </>
  );
}

function PackUp({ v, className }: { v: V; className: string }) {
  return (
    <button className={`md-btn-red ${className}`} disabled={v.locked} onClick={() => void gameStore.getState().packUp()}>
      <span className="text-lg font-bold">Pack up</span>
      <span className="text-[11px]">close position</span>
    </button>
  );
}

/** Slides its content open and closed. Closed content stays in the page but cannot be tapped or focused. */
function Fold({ open, className, children }: { open: boolean; className?: string; children: ReactNode }) {
  return (
    <div
      inert={!open}
      className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"} ${className ?? ""}`}
    >
      <div className="min-h-0 min-w-0 overflow-hidden">{children}</div>
    </div>
  );
}

function LedgerWide({ v }: { v: V }) {
  const folded = useUi((s) => s.folded);
  const col = "flex flex-col gap-px";
  return (
    <div className="pointer-events-none absolute bottom-3 left-[68px] right-3 z-[2] flex justify-center">
      <div data-hudb="1" className="pointer-events-auto flex w-full max-w-[1160px] flex-wrap items-center text-[#fff6e3]" style={{ background: "#161c2e", border: "3px solid #161c2e", borderRadius: 14, boxShadow: "0 6px 0 rgba(0,0,0,.25)" }}>
        <div className="flex flex-[1_1_100%] items-center gap-2 overflow-x-auto p-1.5">
          <Tabs v={v}>
            {folded && (
              <span className="flex min-w-0 flex-col px-2 leading-tight">
                <span className="truncate text-sm font-semibold">{v.danger}</span>
                <span className="truncate text-xs">
                  <Guarded v={v} />
                </span>
              </span>
            )}
          </Tabs>
          {folded && <PackUp v={v} className="flex min-h-14 min-w-28 flex-none flex-col items-center justify-center pb-1.5 leading-tight" />}
          <button
            className="md-btn flex h-11 w-11 flex-none items-center justify-center"
            aria-expanded={!folded}
            aria-label={folded ? "Show trade details" : "Hide trade details"}
            title={folded ? "Show trade details" : "Hide trade details"}
            onClick={() => uiStore.setState({ folded: !folded })}
          >
            <Chevron up={folded} />
          </button>
        </div>
        <Fold open={!folded} className="flex-[1_1_100%]">
          <div className="flex flex-wrap items-center border-t-2 border-[#26304a]">
            <div className="flex min-w-0 flex-1 flex-col gap-3.5 px-4 py-3.5">
              <div className="flex flex-wrap items-start gap-x-7 gap-y-3">
              <div className={col}>
                <span className={label}>Farm</span>
                <span className="flex items-center gap-1.5 text-[17px] font-semibold">
                  <span className="h-2.5 w-2.5" style={{ background: v.f.colour }} />
                  {v.f.produce} · {v.p.good}
                </span>
                <span className={sub}>market</span>
              </div>
              <div className={col}>
                <span className={label}>Crates · stack</span>
                <span className="whitespace-nowrap text-[17px] font-semibold">
                  {v.crates} ×{v.p.leverage}
                </span>
                <span className={sub}>
                  {v.p.side} · {fu(v.p.collateralUsdc)} loaded
                </span>
              </div>
              <div className={col}>
                <span className={label}>Now · mark</span>
                <span className="whitespace-nowrap text-[17px] font-semibold">{fp(v.p.markPrice)}</span>
                <span className={sub}>entry {fp(v.p.entryPrice)}</span>
              </div>
              <div className={col}>
                <span className={label}>Takings</span>
                <span className="whitespace-nowrap text-[26px] font-bold leading-none" style={{ color: lite(v.p.netPnl) }}>
                  {v.pnl}
                </span>
                <Costs v={v} />
              </div>
              </div>
              <div className="flex flex-wrap items-start gap-x-7 gap-y-3 border-t-2 border-[#26304a] pt-3.5">
              <div className={col}>
                <span className={label}>Rent · funding</span>
                <span className="whitespace-nowrap text-base font-semibold">{v.rent}</span>
                <span className={sub}>{v.rentSub}</span>
              </div>
              <div className="flex min-w-[200px] flex-col gap-[3px]">
                <span className={label}>Danger · liquidation</span>
                <span className="text-[15px] font-semibold leading-tight">{v.danger}</span>
                <RiskBar v={v} />
                <span className={sub}>
                  {v.burn} · <Guarded v={v} />
                </span>
              </div>
              <span className="flex-[1_1_100%] text-[13px] leading-snug">
                {v.rain} {v.wind}
              </span>
              </div>
            </div>
            <div className="flex items-stretch gap-2 p-2.5">
              <GuardButtons v={v} className="flex min-h-[70px] min-w-[104px] flex-col items-center justify-center px-2 pb-1.5 leading-tight" />
              <PackUp v={v} className="flex min-h-[70px] min-w-28 flex-col items-center justify-center leading-tight" />
            </div>
          </div>
        </Fold>
      </div>
    </div>
  );
}

/** Price result, tolls and rent. The tolls open into their two parts. */
function Costs({ v }: { v: V }) {
  const [open, setOpen] = useState(false);
  return (
    <span className={sub}>
      {v.price} ·{" "}
      <button
        className="cursor-pointer underline decoration-dotted underline-offset-2"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
      >
        {v.tolls}
        {open ? ` (${v.tollParts})` : ""}
      </button>{" "}
      · {v.rentSoFar}
    </span>
  );
}

function Guarded({ v }: { v: V }) {
  return <span style={{ color: v.guarded ? "#7fd88f" : "#f2c14e" }}>{v.guards}</span>;
}

function RiskBar({ v }: { v: V }) {
  return (
    <div className="relative h-2 bg-[#33405e]">
      <div className="absolute inset-y-0 left-0" style={{ width: v.riskW, background: v.riskColor }} />
    </div>
  );
}

function LedgerNarrow({ v }: { v: V }) {
  const expanded = useUi((s) => s.expanded);
  const toggle = () => uiStore.setState({ expanded: !expanded, purse: false });
  return (
    <div data-hudb="1" className="absolute inset-x-0 bottom-0 z-[2] max-h-[calc(100dvh-72px)] overflow-y-auto px-3.5 pt-1 text-[#fff6e3]" style={{ background: "#161c2e", paddingBottom: "calc(12px + env(safe-area-inset-bottom))", boxShadow: "0 -4px 0 rgba(0,0,0,.2)" }}>
      <button onClick={toggle} aria-expanded={expanded} aria-label={expanded ? "Hide trade details" : "Show trade details"} className="-mt-1 flex h-8 w-full items-center justify-center text-[#b8c4d6]">
        <Chevron up={!expanded} />
      </button>
      <div className="-mx-3.5 flex items-stretch gap-2 overflow-x-auto px-3.5">
        <Tabs v={v} icon brief={!expanded} />
      </div>
      <Fold open={expanded}>
        <div className="mt-2.5 border-t-2 border-[#26304a] pb-1 pt-2.5">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="md-label truncate text-[11px] text-[#b8c4d6]">
            {v.f.produce} · {v.p.good} · {v.crates} ({v.p.side}) ×{v.p.leverage}
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-[28px] font-bold leading-tight" style={{ color: lite(v.p.netPnl) }}>
              {v.pnl}
            </span>
            <span className="text-[13px]" style={{ color: lite(v.p.netPnl) }}>
              {v.pnlPct}
            </span>
          </div>
          <div className="text-[12px] text-[#a3afc4]">
            <Costs v={v} />
          </div>
        </div>
        <PackUp v={v} className="flex min-h-[54px] min-w-24 flex-none flex-col items-center justify-center leading-tight" />
      </div>
          <div className="mt-3 grid grid-cols-3 gap-2.5 border-t-2 border-[#26304a] pt-3">
            {[
              ["Load × stack", v.load, "margin × lev."],
              ["Now", fp(v.p.markPrice), `entry ${fp(v.p.entryPrice)}`],
              ["Rent", v.rent, v.rentSub],
            ].map(([a, b, c]) => (
              <div key={a} className="flex flex-col">
                <span className="md-label text-[11px] text-[#b8c4d6]">{a}</span>
                <span className="text-[15px] font-semibold">{b}</span>
                <span className="text-[11px] text-[#a3afc4]">{c}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-col gap-1">
            <span className={label}>Danger · liquidation</span>
            <span className="text-[13px]">{v.danger}</span>
            <RiskBar v={v} />
            <span className={sub}>
              {v.burn} · <Guarded v={v} />
            </span>
            <span className={sub}>{v.rain}</span>
            <span className={sub}>{v.wind}</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <GuardButtons v={v} className="flex min-h-[64px] flex-col items-center justify-center pb-1.5 leading-tight" />
          </div>
        </div>
      </Fold>
    </div>
  );
}

function FarmBoard() {
  const prices = useGameStore((s) => s.prices);
  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-3 z-[2] flex justify-center">
      <div data-hudb="1" className="pointer-events-auto flex max-w-full items-center gap-2 overflow-x-auto p-2" style={{ background: "#161c2e", border: "3px solid #161c2e", borderRadius: 14, boxShadow: "0 6px 0 rgba(0,0,0,.25)" }}>
        <div className="flex flex-none flex-col px-2 text-[#fff6e3]">
          <span className="md-label text-[12px]">Pick a farm</span>
          <span className="text-xs text-[#b8c4d6]">to open a trade</span>
        </div>
        {FARM_ORDER.map((g) => {
          const f = FARMS[g], t = prices[g];
          return (
            <button key={g} onClick={() => pickFarm(g)} className="md-btn flex min-h-[50px] flex-none items-center gap-2 py-1 pl-2 pr-3 text-left">
              <span className="h-3.5 w-3.5 flex-none border-2 border-[#161c2e]" style={{ background: f.colour }} />
              <span className="flex flex-col leading-tight">
                <span className="text-[15px] font-bold">
                  {f.produce} <span className="text-[12px] font-medium text-[#5b4a36]">{g}</span>
                </span>
                <span className="text-[13px]">
                  {t ? fp(t.mark) : "…"} <span style={{ color: dark(t?.change60s ?? 0) }}>{t ? pc(t.change60s) : ""}</span>
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
