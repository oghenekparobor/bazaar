"use client";

// Top left (SPEC.md "HUD"): Paper/Live switch. Paper is sky blue, Live is red; Live is never ambiguous.
// Blocked while the trader is out at the market.

import { gameStore, useGameStore } from "@/store/gameStore";

export function ModeSwitch() {
  const mode = useGameStore((s) => s.mode);
  const out = useGameStore((s) => s.trader.phase !== "home" || !!s.engine?.position || !!s.engine?.busy);
  const { setMode } = gameStore.getState();
  const item = (m: "paper" | "live", label: string, on: string) => (
    <button
      role="radio"
      aria-checked={mode === m}
      className={`px-3 py-1 text-sm font-bold uppercase tracking-wide transition ${mode === m ? `${on} text-white` : "text-stone-600 hover:bg-stone-100"} disabled:cursor-not-allowed`}
      disabled={out && mode !== m}
      onClick={() => setMode(m)}
    >
      {label}
    </button>
  );
  return (
    <div
      role="radiogroup"
      aria-label="Mode"
      title={out ? "Bring the trader home before switching" : undefined}
      className="flex overflow-hidden rounded-full bg-white/90 shadow"
    >
      {item("paper", "Paper", "bg-sky-700")}
      {item("live", "Live", "bg-red-700")}
    </div>
  );
}
