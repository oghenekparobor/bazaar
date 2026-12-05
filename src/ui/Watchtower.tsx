"use client";

// The lookout: the enlarged price chart of any market.

import { useEffect } from "react";
import type { Good } from "@/engine/types";
import { FARM_ORDER, PLACES } from "@/game/farms";
import { gameStore, useGameStore } from "@/store/gameStore";
import { PriceChart, TimeframePicker } from "./Chart";

export function Watchtower() {
  const open = useGameStore((s) => s.watchtower);
  const good = useGameStore((s): Good => s.chartGood ?? s.crew.good ?? s.selectedGood ?? s.assigned[s.focus]);
  const assigned = useGameStore((s) => s.assigned);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && gameStore.getState().setWatchtower(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  const close = () => gameStore.getState().setWatchtower(false);

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="watchtower-title"
        className="md-panel w-[860px] max-w-[calc(100vw-1rem)] p-3 sm:p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 id="watchtower-title" className="text-lg font-bold">
            From the lookout
          </h2>
          <button className="md-btn h-10 w-10 text-xl font-bold" onClick={close} aria-label="Close">
            ×
          </button>
        </div>
        <div className="mb-2 flex flex-wrap justify-between gap-2">
          <div className="flex flex-wrap gap-1">
            {FARM_ORDER.map((id) => [assigned[id], PLACES[id].name] as const).map(([g, name]) => (
              <button key={g} aria-pressed={g === good} className="md-seg min-h-10 px-2.5 text-sm font-semibold" onClick={() => gameStore.getState().setWatchtower(true, g)}>
                {g} · {name}
              </button>
            ))}
          </div>
          <TimeframePicker />
        </div>
        <PriceChart good={good} />
      </div>
    </div>
  );
}
