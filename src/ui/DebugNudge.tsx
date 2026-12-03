"use client";

// ?debug=1 only: shift the price (or force the liquidity level) of the good being traded, to rehearse endings and record the demo.
// The HUD shows "Simulated price" whenever an offset is active.

import { FARM_NAME } from "@/game/farms";
import { gameStore, useGameStore } from "@/store/gameStore";

const LEVELS = ["deep", "normal", "thin"] as const;
const WINDS = ["low", "normal", "high", "extreme"] as const;
const STEPS = [-0.01, -0.0025, 0.0025, 0.01];

export function DebugNudge() {
  const enabled = useGameStore((s) => s.debug.enabled);
  const good = useGameStore((s) => s.crew.good ?? s.selectedGood);
  const offset = useGameStore((s) => (good ? (s.debug.offsets[good] ?? 0) : 0));
  const forced = useGameStore((s) => (good ? s.debug.liquidity[good] : undefined));
  const wind = useGameStore((s) => (good ? s.debug.wind[good] : undefined));
  const live = useGameStore((s) => s.mode === "live");
  if (!enabled || !good || live) return null; // Live never uses simulated prices
  const { nudge, forceLiquidity, forceWind, forceBurst } = gameStore.getState();

  return (
    <div className="absolute left-4 top-16 flex flex-wrap items-center gap-1 rounded-lg bg-black/70 px-3 py-2 font-mono text-xs text-white">
      <span className="mr-1 opacity-75">
        debug · {FARM_NAME[good]} {(offset * 100).toFixed(2)}%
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
      <span className="ml-2 opacity-75">rain</span>
      {LEVELS.map((l) => (
        <button key={l} aria-pressed={forced === l} className="rounded bg-white/15 px-2 py-1 hover:bg-white/30 aria-pressed:bg-white/40" onClick={() => forceLiquidity(good, forced === l ? null : l)}>
          {l}
        </button>
      ))}
      <span className="ml-2 opacity-75">wind</span>
      {WINDS.map((l) => (
        <button key={l} aria-pressed={wind === l} className="rounded bg-white/15 px-2 py-1 hover:bg-white/30 aria-pressed:bg-white/40" onClick={() => forceWind(good, wind === l ? null : l)}>
          {l}
        </button>
      ))}
      <span className="ml-2 opacity-75">stampede</span>
      {(["up", "down"] as const).map((d) => (
        <button key={d} className="rounded bg-white/15 px-2 py-1 hover:bg-white/30" onClick={() => forceBurst(good, d)}>
          {d}
        </button>
      ))}
    </div>
  );
}
