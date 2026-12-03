"use client";

// Shown once, the first time the player switches to Live (SPEC.md "Panels").

import { useEffect } from "react";
import { gameStore, useGameStore } from "@/store/gameStore";
import { uiStore } from "@/store/uiStore";

export function LiveWarning() {
  const open = useGameStore((s) => s.liveWarning);
  const oneTap = useGameStore((s) => s.oneTap);
  const live = useGameStore((s) => s.mode === "live");
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && gameStore.getState().dismissLiveWarning();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  if (!open) return null;
  const { acceptLiveWarning, dismissLiveWarning } = gameStore.getState();
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center p-3.5" style={{ background: "rgba(22,28,46,.6)" }}>
      <div role="dialog" aria-modal="true" aria-labelledby="live-warning-title" className="md-panel w-full max-w-sm p-5">
        <h2 id="live-warning-title" className="mb-2 text-2xl font-bold text-[#a8322a]">
          Live uses real money
        </h2>
        <ul className="mb-4 list-disc space-y-1 pl-5 text-sm">
          <li>Every trade is a real order on Phoenix, paid with real USDC from your own wallet.</li>
          <li>Stacks are real leverage: at ×10 a move of about 9% against you loses everything you loaded.</li>
          {oneTap && <li>One-tap is on: your tap in the game is the approval. No wallet popup follows.</li>}
          <li>The farm can be burned down (liquidated). Coins lost that way do not come back.</li>
          <li>
            Bazaar records Live trades made here.{" "}
            <button className="font-semibold underline" onClick={() => (dismissLiveWarning(), uiStore.getState().open("settings"))}>
              What Bazaar records
            </button>
          </li>
        </ul>
        <div className="flex gap-2">
          <button className="md-btn min-h-12 flex-1 font-semibold" onClick={dismissLiveWarning}>
            {live ? "Not now" : "Stay in Paper"}
          </button>
          <button className="md-btn-red min-h-12 flex-1 font-bold" onClick={acceptLiveWarning}>
            {live ? "I understand" : "I understand, go Live"}
          </button>
        </div>
      </div>
    </div>
  );
}
