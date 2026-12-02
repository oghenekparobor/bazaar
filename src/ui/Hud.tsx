"use client";

// HUD (SPEC.md "HUD"): mode at top left, coins at home and at market top centre,
// and, while a position is open, a bottom bar with the plain numbers and Pack up.
// Paper/Live switch and wallet button arrive in step 13.

import { distanceToFloodPct } from "@/engine/math";
import { GOOD_NAME } from "@/game/layout";
import { gameStore, useGameStore } from "@/store/gameStore";
import { money, price, signedMoney } from "./common";
import { Guards } from "./Guards";

export function Hud() {
  const engine = useGameStore((s) => s.engine);
  const phase = useGameStore((s) => s.trader.phase);
  const simulated = useGameStore((s) => Object.values(s.debug.offsets).some((o) => o));
  const { packUp, dismissError, resetPaper } = gameStore.getState();
  if (!engine) return null;
  const p = engine.position;

  return (
    <>
      <header className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-4">
        <div className="pointer-events-auto flex items-center gap-2">
          <span className="rounded-full bg-sky-700 px-3 py-1 text-sm font-bold uppercase tracking-wide text-white shadow">
            Paper
          </span>
          {simulated && (
            <span className="rounded-full bg-fuchsia-700 px-3 py-1 text-sm font-bold uppercase tracking-wide text-white shadow">
              Simulated price
            </span>
          )}
          {engine.mode === "paper" && !p && (
            <button className="rounded bg-white/80 px-2 py-1 text-xs text-stone-700 shadow hover:bg-white" onClick={resetPaper}>
              Reset paper coins
            </button>
          )}
        </div>
        <div className="flex gap-6 rounded-lg bg-white/85 px-4 py-2 text-sm text-stone-800 shadow">
          <span>
            Coins at home <b>{money(engine.walletUsdc)}</b>
          </span>
          <span>
            Coins at market <b>{money(engine.marketUsdc)}</b>
          </span>
        </div>
        <div className="w-40" />
      </header>

      {engine.error && (
        <div className="absolute left-1/2 top-16 flex -translate-x-1/2 items-center gap-3 rounded-lg bg-red-700 px-4 py-2 text-sm text-white shadow-lg">
          <span>{engine.error}</span>
          <button className="font-bold opacity-80 hover:opacity-100" onClick={dismissError} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}

      {p && (
        <footer className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-5 whitespace-nowrap rounded-lg bg-stone-900/90 px-5 py-3 text-sm text-stone-100 shadow-lg">
          <Stat label="Good" value={`${GOOD_NAME[p.good]} · ${p.good}`} />
          <Stat label="Crates" value={p.side === "long" ? "Full (long)" : "IOU (short)"} />
          <Stat label="Load" value={`${money(p.collateralUsdc)} × ${p.leverage}`} />
          <Stat label="Entry" value={price(p.entryPrice)} />
          <Stat label="Now" value={price(p.markPrice)} />
          <div className="min-w-36">
            <p className="text-xs uppercase text-stone-400">Profit / loss</p>
            <p className={`text-xl font-bold ${p.unrealizedPnl > 0 ? "text-green-400" : p.unrealizedPnl < 0 ? "text-red-400" : ""}`}>
              {signedMoney(p.unrealizedPnl)}
            </p>
          </div>
          <Stat label="Flood in" value={floodDistance(p.side, p.markPrice, p.liqPrice)} />
          <Guards position={p} disabled={phase !== "at-stall" || !!engine.busy} />
          <button
            className="rounded bg-amber-600 px-4 py-2 font-bold text-white hover:bg-amber-500 disabled:opacity-40"
            disabled={phase !== "at-stall" || !!engine.busy}
            onClick={() => void packUp()}
          >
            Pack up
          </button>
        </footer>
      )}
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs uppercase text-stone-400">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  );
}

const floodDistance = (side: "long" | "short", mark: number, liq: number) => {
  const d = distanceToFloodPct(side, mark, liq);
  return d == null ? "no flood" : `${d.toFixed(2)}% away`;
};
