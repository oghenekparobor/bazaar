"use client";

// Farm names, states and the chips that switch between farms (SPEC-UPDATE-2.md, Market Day v15).

import { useEffect, useState } from "react";
import { hoursOf } from "@/engine/markets";
import type { AssetClass, FarmId, Good } from "@/engine/types";
import { FARM_ORDER, PLACES, farmOf } from "@/game/farms";
import { stageText } from "@/game/mapping";
import { coinsOnFarms, gameStore, marketOf, useGameStore, working, type GameStore } from "@/store/gameStore";
import { pickFarm } from "./actions";
import { dark, dur, fp, lite, sg } from "./format";

/** Clock for countdowns. 0 until the page has loaded: Date.now() during render is not allowed in a prerender. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** The name, product and colour of the farm a market is on. */
export const useFarmOf = (good: Good) => farmOf(useGameStore((s) => s.assigned), good);

export const CLASS_NAME: Record<AssetClass, string> = { crypto: "Crypto", equity: "Stock", etf: "ETF", commodity: "Commodity", fx: "FX" };

/** One farm in a few words, and how urgent it is. */
export function farmState(s: GameStore, id: FarmId, now: number) {
  const t = s.farms[id], good = s.assigned[id], p = t.engine?.position ?? null, d = t.farm?.danger.value ?? 0;
  const hours = hoursOf(now ? marketOf(s, good) : undefined, now);
  const left = hours.next ? dur(hours.next - now) : null;
  const text = t.opening
    ? "At the toll gate"
    : p
      ? d >= 0.25 ? (d >= 0.75 ? "Ablaze" : stageText(p.side, d)) : `Working ${sg(p.netPnl)}`
      : t.ending?.reason === "liquidated" ? "Burned down" : hours.open ? "Idle · tap to trade" : `Closed${left ? ` · ${left}` : ""}`;
  return { good, p, danger: d, hours, left, text };
}

/** Show a farm: its trade when it is working, the trade sheet when it is idle. */
const openFarm = (id: FarmId) => () => pickFarm(id);

/** The three farms as tabs. The one in focus is the one the panel below describes. */
export function FarmChips({ compact }: { compact?: boolean }) {
  const s = useGameStore((x) => x), now = useNow(5000);
  return (
    <>
      {FARM_ORDER.map((id) => {
        const f = PLACES[id], v = farmState(s, id, now), on = s.focus === id && !!v.p, hot = v.danger >= 0.5;
        const bg = hot ? (v.danger >= 0.75 ? "#e88a7f" : "#f2c14e") : on ? "#f4ead0" : "#26304a", ink = hot || on ? "#161c2e" : "#fff6e3";
        return (
          <button
            key={id}
            aria-pressed={on}
            onClick={openFarm(id)}
            className={`flex min-h-12 flex-none items-center gap-2 px-2.5 py-1 text-left ${compact ? "" : "min-w-[150px] flex-1"}`}
            style={{ background: bg, color: ink, boxShadow: on ? "inset 0 0 0 3px #f2c14e" : undefined }}
          >
            <span className="h-3 w-3 flex-none border-2 border-[#161c2e]" style={{ background: f.colour }} />
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="whitespace-nowrap text-[15px] font-bold">
                {v.good} {!compact && <span className="text-[12px] font-medium opacity-80">{f.name}</span>}
              </span>
              <span className="whitespace-nowrap text-xs font-semibold" style={{ color: hot || !v.p ? undefined : on ? dark(v.p.netPnl) : lite(v.p.netPnl) }}>
                {compact && v.p && v.danger < 0.25 ? sg(v.p.netPnl) : compact && !v.p ? v.text.split(" · ")[0] : v.text}
              </span>
            </span>
          </button>
        );
      })}
    </>
  );
}

/** Wide screens: the three farms under the Paper / Live switch, readable from anywhere on the island. */
export function FarmRows() {
  const s = useGameStore((x) => x), now = useNow(5000);
  if (!s.engine) return null;
  return (
    <div className="pointer-events-none absolute left-[68px] top-[76px] z-[2] hidden w-[210px] flex-col gap-1.5 min-[1100px]:flex">
      {FARM_ORDER.map((id) => {
        const f = PLACES[id], v = farmState(s, id, now), mark = s.prices[v.good]?.mark;
        const bg = !v.p ? "#e6d3a6" : v.danger >= 0.75 ? "#e88a7f" : v.danger >= 0.5 ? "#f2c14e" : "#f4ead0";
        return (
          <button key={id} onClick={openFarm(id)} className="pointer-events-auto flex items-center gap-2 border-[3px] border-[#161c2e] px-2 py-1 text-left text-[#161c2e]" style={{ background: bg }}>
            <span className="h-3 w-3 flex-none border-2 border-[#161c2e]" style={{ background: f.colour }} />
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="text-[15px] font-bold">{v.good}</span>
              <span className="truncate text-[11px]">
                {f.name} · {v.p ? `${v.p.side} ×${v.p.leverage}` : s.farms[id].opening ? "at the gate" : v.hours.open ? "idle" : "closed"}
              </span>
            </span>
            <span className="text-sm font-bold" style={{ color: v.p && v.danger < 0.5 ? dark(v.p.netPnl) : undefined }}>
              {v.p ? sg(v.p.netPnl) : mark ? fp(mark) : "…"}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export const useOnFarms = () => {
  const coins = useGameStore((s) => coinsOnFarms(s).coins), net = useGameStore((s) => coinsOnFarms(s).net), n = useGameStore((s) => working(s).length);
  return { coins, net, n };
};

/** Offered when two or more farms are working. Each trade closes in turn. */
export function PackUpAll({ className }: { className: string }) {
  const { n } = useOnFarms();
  const [busy, setBusy] = useState(false);
  if (n < 2 && !busy) return null;
  return (
    <button
      className={`md-btn-red ${className}`}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void gameStore.getState().packUpAll().finally(() => setBusy(false));
      }}
    >
      <span className="whitespace-nowrap text-[15px] font-bold">Pack up all · {n}</span>
      <span className="text-[11px]">close every trade</span>
    </button>
  );
}
