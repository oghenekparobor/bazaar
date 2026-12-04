"use client";

// "Change the gold mine's sign": put any Phoenix market behind an idle farm (SPEC-UPDATE-2.md).

import { useState } from "react";
import { gameMax } from "@/engine/math";
import { hoursOf } from "@/engine/markets";
import type { AssetClass, Good } from "@/engine/types";
import { PLACES, farmIdOf } from "@/game/farms";
import { canSwitch, gameStore, marketOf, useGameStore } from "@/store/gameStore";
import { showToast, uiStore, useUi } from "@/store/uiStore";
import { useNow } from "./farms";
import { dark, dur, fp, pc } from "./format";

const TABS: [AssetClass, string][] = [["crypto", "Crypto"], ["equity", "Stocks"], ["etf", "ETFs"], ["commodity", "Commodities"], ["fx", "FX"]];

export function usePickerTitle() {
  const id = useUi((s) => s.pickFor);
  const good = useGameStore((s) => s.assigned[id]), name = useGameStore((s) => marketOf(s, good)?.name);
  return { title: `Change the ${PLACES[id].name.toLowerCase()}'s sign`, sub: `now ${good}${name && name !== good ? ` · ${name}` : ""}` };
}

export function Picker() {
  const id = useUi((s) => s.pickFor), f = PLACES[id];
  const markets = useGameStore((s) => s.markets), assigned = useGameStore((s) => s.assigned), prices = useGameStore((s) => s.prices);
  const free = useGameStore((s) => canSwitch(s, id)), now = useNow(30_000);
  const here = assigned[id];
  const [tab, setTab] = useState<AssetClass>(() => markets.find((m) => m.symbol === here)?.assetClass ?? "crypto");
  const [query, setQuery] = useState(""), [pick, setPick] = useState<Good | null>(null);
  const q = query.trim().toLowerCase();
  const rows = markets.filter((m) => (q ? m.symbol.toLowerCase().includes(q) || m.name.toLowerCase().includes(q) : m.assetClass === tab));
  const go = () => {
    if (!pick || !gameStore.getState().assignFarm(id, pick)) return showToast("The sign did not change", "This farm is busy, or another farm already has that market.", "#ff9a8a");
    uiStore.getState().close();
    showToast(`New sign on the ${f.name.toLowerCase()}`, `${here} → ${pick} · free, nothing sent to the exchange`, "#f2c14e");
  };
  const reset = () => {
    gameStore.getState().resetAssignments();
    uiStore.getState().close();
  };
  return (
    <div className="flex flex-col gap-3 px-3.5 pb-4 pt-3">
      {!free && <div className="bg-[#161c2e] px-3 py-2.5 text-sm text-[#fff6e3]">Close this farm&apos;s trade and clear its traps to switch.</div>}
      <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search ticker or name" aria-label="Search markets" className="min-h-11 border-[3px] border-[#161c2e] bg-[#fff6e3] px-3 text-base" />
      <div className="flex flex-wrap gap-1.5">
        {TABS.map(([k, l]) => (
          <button key={k} aria-pressed={!q && tab === k} onClick={() => (setTab(k), setQuery(""))} className="md-seg min-h-10 px-2.5 text-sm font-semibold">
            {l}
          </button>
        ))}
      </div>
      {!q && (tab === "equity" || tab === "etf") && <p className="text-xs text-[#5f5140]">Stocks keep hours. Outside them, prices are held within a set range.</p>}
      <div className="flex max-h-[34dvh] min-[720px]:max-h-[46vh] flex-col gap-2 overflow-y-auto">
        {!markets.length && <p className="py-3 text-sm">Loading Phoenix&apos;s markets…</p>}
        {!!markets.length && !rows.length && <p className="py-3 text-sm">No market matches.</p>}
        {rows.map((m) => {
          const on = farmIdOf(assigned, m.symbol), hours = hoursOf(now ? m : undefined, now), mark = prices[m.symbol]?.mark ?? m.mark;
          const note = on === id ? "On this farm now" : on ? `On your ${PLACES[on].name.toLowerCase()}` : "";
          return (
            <button key={m.symbol} aria-pressed={pick === m.symbol} disabled={!free || !!on} onClick={() => setPick(m.symbol)} className="md-seg flex min-h-[58px] flex-none items-center gap-2.5 px-2.5 py-1.5 text-left" style={on === id ? { background: "#f2c14e", opacity: 1 } : undefined}>
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <span className="truncate text-[17px] font-bold">
                  {m.symbol} <span className="text-[12px] font-medium opacity-80">{m.name}</span>
                </span>
                <span className="text-xs opacity-85">
                  crew up to ×{gameMax(m.maxLeverage)} · {!m.hasHours ? "never closes" : `${hours.open ? "open" : "closed"}${hours.next ? `, ${hours.open ? "closes" : "opens"} in ${dur(hours.next - now)}` : ""}`}
                </span>
                {note && <span className="text-xs font-semibold">{note}</span>}
              </span>
              <span className="flex flex-col items-end leading-tight">
                <span className="text-[15px] font-semibold">{mark ? fp(mark) : "…"}</span>
                {m.dayChange != null && (
                  <span className="text-xs" style={{ color: pick === m.symbol ? undefined : dark(m.dayChange) }}>
                    {pc(m.dayChange)} today
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      <button className="min-h-14 border-[3px] border-[#161c2e] text-lg font-bold text-[#fff6e3] shadow-[4px_4px_0_#161c2e]" style={{ background: pick && free ? "#e8730c" : "#b5a587" }} disabled={!pick || !free} onClick={go}>
        {pick ? `Put ${pick} behind the ${f.name.toLowerCase()}` : "Pick a market above"}
      </button>
      <button className="md-btn min-h-[46px] text-sm font-semibold" onClick={reset}>
        Reset to defaults · SOL, BTC, ETH
      </button>
      <p className="text-[11px] leading-snug text-[#5f5140]">Phoenix&apos;s live market list. Changing a sign is free and sends nothing to the exchange. Pre-IPO markets are left out for now.</p>
    </div>
  );
}
