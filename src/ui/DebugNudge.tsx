"use client";

// ?debug=1 only: shift the price of the good being traded, to rehearse endings and record the demo.
// The HUD shows "Simulated price" whenever an offset is active.

import { GOOD_NAME } from "@/game/layout";
import { gameStore, useGameStore } from "@/store/gameStore";

const STEPS = [-0.01, -0.0025, 0.0025, 0.01];

export function DebugNudge() {
  const enabled = useGameStore((s) => s.debug.enabled);
  const good = useGameStore((s) => s.trader.good ?? s.selectedGood);
  const offset = useGameStore((s) => (good ? (s.debug.offsets[good] ?? 0) : 0));
  const live = useGameStore((s) => s.mode === "live");
  if (!enabled || !good || live) return null; // Live never uses simulated prices
  const { nudge } = gameStore.getState();

  return (
    <div className="absolute left-4 top-16 flex items-center gap-1 rounded-lg bg-black/70 px-3 py-2 font-mono text-xs text-white">
      <span className="mr-1 opacity-75">
        debug · {GOOD_NAME[good]} {(offset * 100).toFixed(2)}%
      </span>
      {STEPS.map((d) => (
        <button key={d} className="rounded bg-white/15 px-2 py-1 hover:bg-white/30" onClick={() => nudge(good, d)}>
          {d > 0 ? "+" : ""}
          {(d * 100).toFixed(2)}%
        </button>
      ))}
      <button className="rounded bg-white/15 px-2 py-1 hover:bg-white/30" onClick={() => nudge(good, null)}>
        live
      </button>
    </div>
  );
}
