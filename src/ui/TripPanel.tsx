"use client";

// Step 8 version of the trip panel: choose crates and load size, then send the trader.
// Step 9 adds the coins slider, the position summary and the engine.

import { LOAD_SIZES, type LoadSize } from "@/engine/math";
import { GOOD_NAME } from "@/game/layout";
import { gameStore, useGameStore } from "@/store/gameStore";

const LOAD_LABEL: Record<LoadSize, string> = { backpack: "Backpack", cart: "Donkey cart", caravan: "Caravan" };

export function TripPanel() {
  const selectedGood = useGameStore((s) => s.selectedGood);
  const trip = useGameStore((s) => s.trip);
  const trader = useGameStore((s) => s.trader);
  const mark = useGameStore((s) => (s.selectedGood ? s.prices[s.selectedGood]?.mark : undefined));
  const { setTrip, sendTrader, packUp, selectGood } = gameStore.getState(); // actions are stable

  if (trader.phase === "walking-out" || trader.phase === "walking-home") {
    return (
      <Panel>
        <p className="text-sm text-stone-600">
          Trader is {trader.phase === "walking-out" ? "on the way to" : "coming home from"} the {GOOD_NAME[trader.good!]}{" "}
          stall…
        </p>
      </Panel>
    );
  }

  if (trader.phase === "at-stall") {
    return (
      <Panel>
        <h2 className="text-lg font-bold">Trading {GOOD_NAME[trader.good!]}</h2>
        <button className="mt-3 w-full rounded bg-stone-800 py-2 font-bold text-white hover:bg-stone-700" onClick={packUp}>
          Pack up
        </button>
      </Panel>
    );
  }

  if (!selectedGood) {
    return (
      <Panel>
        <p className="text-sm text-stone-600">Click a stall to pick a good: meat (SOL), fish (BTC) or grain (ETH).</p>
      </Panel>
    );
  }

  const choice = (active: boolean) =>
    `flex-1 rounded border px-2 py-1.5 text-sm ${active ? "border-stone-800 bg-stone-800 text-white" : "border-stone-300 hover:bg-stone-100"}`;

  return (
    <Panel>
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-bold capitalize">
          {GOOD_NAME[selectedGood]} · {selectedGood}
        </h2>
        <button className="text-sm text-stone-500 hover:underline" onClick={() => selectGood(null)}>
          close
        </button>
      </div>
      <p className="mb-3 text-2xl font-bold">{mark ? `$${mark.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : "…"}</p>

      <p className="mb-1 text-xs uppercase text-stone-500">Crates</p>
      <div className="mb-3 flex gap-2">
        <button className={choice(trip.side === "long")} onClick={() => setTrip({ side: "long" })}>
          Full crates (long)
        </button>
        <button className={choice(trip.side === "short")} onClick={() => setTrip({ side: "short" })}>
          IOU crates (short)
        </button>
      </div>

      <p className="mb-1 text-xs uppercase text-stone-500">Load</p>
      <div className="mb-4 flex gap-2">
        {(Object.keys(LOAD_SIZES) as LoadSize[]).map((k) => (
          <button key={k} className={choice(trip.load === k)} onClick={() => setTrip({ load: k })}>
            {LOAD_LABEL[k]} {LOAD_SIZES[k]}x
          </button>
        ))}
      </div>

      <button className="w-full rounded bg-amber-600 py-2 font-bold text-white hover:bg-amber-500" onClick={sendTrader}>
        Send trader
      </button>
    </Panel>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  return (
    <aside className="absolute right-4 top-4 w-80 rounded-lg border border-stone-300 bg-amber-50/95 p-4 text-stone-900 shadow-lg">
      {children}
    </aside>
  );
}
