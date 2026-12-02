// The one store both the Phaser scene and the React HUD read (SPEC.md "Architecture").
// Scene and HUD never import an engine: they read state here and call actions here.
// Step 8: prices, stall selection, trip settings and the trader's walk.
// Step 9 wires the paper engine in behind sendTrader / packUp.

import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { LoadSize } from "@/engine/math";
import { PhoenixPriceFeed } from "@/engine/priceFeed";
import { GOODS, type Good, type PriceTick, type Side } from "@/engine/types";

/** Where the trader is. The scene animates between these; the store owns the truth. */
export type TraderPhase = "home" | "walking-out" | "at-stall" | "walking-home";

export interface GameStore {
  prices: Partial<Record<Good, PriceTick>>;
  selectedGood: Good | null;
  trip: { side: Side; coins: number; load: LoadSize };
  trader: { phase: TraderPhase; good: Good | null; load: LoadSize; side: Side };

  selectGood(good: Good | null): void;
  setTrip(patch: Partial<GameStore["trip"]>): void;
  sendTrader(): void;
  packUp(): void;
  /** Called by the scene when a walk tween finishes. */
  traderArrived(): void;
}

export const gameStore = createStore<GameStore>()((set, get) => ({
  prices: {},
  selectedGood: null,
  trip: { side: "long", coins: 100, load: "backpack" },
  trader: { phase: "home", good: null, load: "backpack", side: "long" },

  selectGood: (good) => {
    if (get().trader.phase !== "home") return; // one trip at a time
    set({ selectedGood: good });
  },

  setTrip: (patch) => set((s) => ({ trip: { ...s.trip, ...patch } })),

  sendTrader: () => {
    const { selectedGood, trader, trip } = get();
    if (!selectedGood || trader.phase !== "home") return;
    set({ trader: { phase: "walking-out", good: selectedGood, load: trip.load, side: trip.side } });
  },

  packUp: () => {
    const { trader } = get();
    if (trader.phase !== "at-stall") return;
    set({ trader: { ...trader, phase: "walking-home" } });
  },

  traderArrived: () => {
    const { trader } = get();
    if (trader.phase === "walking-out") set({ trader: { ...trader, phase: "at-stall" } });
    else if (trader.phase === "walking-home") set({ trader: { ...trader, phase: "home", good: null }, selectedGood: null });
  },
}));

export const useGameStore = <T>(selector: (s: GameStore) => T) => useStore(gameStore, selector);

// --- live prices ---

let feed: PhoenixPriceFeed | null = null;
let feedUsers = 0;
let feedUnsubs: (() => void)[] = [];

/** Start streaming live marks into the store. Returns a stop function (ref-counted). */
export function startPrices(): () => void {
  feedUsers++;
  if (!feed) {
    feed = new PhoenixPriceFeed({ apiUrl: process.env.NEXT_PUBLIC_PHOENIX_API_URL });
    feedUnsubs = GOODS.map((good) =>
      feed!.subscribe(good, (t) => gameStore.setState((s) => ({ prices: { ...s.prices, [good]: t } }))),
    );
  }
  return () => {
    feedUsers--;
    if (feedUsers > 0 || !feed) return;
    feedUnsubs.forEach((off) => off());
    feed.dispose();
    feed = null;
  };
}
