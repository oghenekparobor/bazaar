"use client";

// Shown once, the first time the player switches to Live (SPEC.md "Panels").

import { useEffect } from "react";
import { gameStore, useGameStore } from "@/store/gameStore";

export function LiveWarning() {
  const open = useGameStore((s) => s.liveWarning);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && gameStore.getState().dismissLiveWarning();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  if (!open) return null;
  const { acceptLiveWarning, dismissLiveWarning } = gameStore.getState();
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/50">
      <div role="dialog" aria-modal="true" aria-labelledby="live-warning-title" className="w-[calc(100vw-2rem)] max-w-sm rounded-lg bg-amber-50 p-5 text-stone-900 shadow-xl">
        <h2 id="live-warning-title" className="mb-2 text-xl font-bold text-red-700">
          Live uses real money
        </h2>
        <ul className="mb-4 list-disc space-y-1 pl-5 text-sm">
          <li>Every trade is a real order on Phoenix, paid with real USDC from your own wallet.</li>
          <li>Crew sizes are real leverage: a crew of 3 works at 20x, so a 5% move against you loses everything you loaded.</li>
          <li>The farm and the sales desk can be washed away. Coins lost that way do not come back.</li>
        </ul>
        <div className="flex gap-2">
          <button className="flex-1 rounded border border-stone-300 py-2 hover:bg-stone-100" onClick={dismissLiveWarning}>
            Stay in Paper
          </button>
          <button className="flex-1 rounded bg-red-700 py-2 font-bold text-white hover:bg-red-600" onClick={acceptLiveWarning}>
            I understand, go Live
          </button>
        </div>
      </div>
    </div>
  );
}
