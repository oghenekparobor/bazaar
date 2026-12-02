// The one store both the Phaser scene and the React HUD read (SPEC.md "Architecture").
// Scene and HUD never import an engine: they read state here and call actions here.

import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { LOAD_SIZES, effectiveLeverage, stopPrice, takeProfitPrice, type LoadSize } from "@/engine/math";
import { NudgeFeed } from "@/engine/nudgeFeed";
import { PaperEngine } from "@/engine/paperEngine";
import { PhoenixPriceFeed } from "@/engine/priceFeed";
import { GOODS, type EngineState, type Good, type PriceTick, type Side, type TradingEngine } from "@/engine/types";
import { deriveStallView, type StallView } from "@/game/mapping";

/** Where the trader is. The scene animates between these; the store owns the truth. */
export type TraderPhase = "home" | "walking-out" | "at-stall" | "walking-home";

export interface Ending {
  reason: NonNullable<EngineState["lastClose"]>["reason"];
  good: Good;
  side: Side;
  coinsIn: number;
  coinsOut: number;
  realizedPnl: number;
  at: number;
}

export interface GameStore {
  /** Live marks per good. */
  prices: Partial<Record<Good, PriceTick>>;
  /** Last 60 s of marks per good, for the trip panel's sparkline. */
  history: Partial<Record<Good, { at: number; mark: number }[]>>;
  maxLeverage: Partial<Record<Good, number>>;
  engine: EngineState | null;

  selectedGood: Good | null;
  trip: { side: Side; coins: number; load: LoadSize };
  trader: { phase: TraderPhase; good: Good | null; load: LoadSize; side: Side };
  /** What the scene draws at the open stall: crowd, chest, fire. null when no position. */
  stall: StallView | null;
  /** The last finished trade, for the summary. */
  ending: Ending | null;
  /** ?debug=1 only: price offsets per good. Any non-zero offset means the HUD says "simulated price". */
  debug: { enabled: boolean; offsets: Partial<Record<Good, number>> };

  selectGood(good: Good | null): void;
  setTrip(patch: Partial<GameStore["trip"]>): void;
  sendTrader(): Promise<void>;
  packUp(): Promise<void>;
  /** Firebreak preset: share f of the loaded coins the player accepts losing (null removes it). */
  setFirebreak(f: number | null): Promise<void>;
  /** Bell preset: share g of the loaded coins the player wants to gain (null removes it). */
  setBell(g: number | null): Promise<void>;
  /** Called by the scene when a walk tween finishes. */
  traderArrived(): void;
  dismissEnding(): void;
  dismissError(): void;
  resetPaper(): void;
  /** ?debug=1 only: shift a good's price by delta (e.g. -0.01), or back to live with null. */
  nudge(good: Good, delta: number | null): void;
}

let engine: TradingEngine | null = null;
let nudgeFeed: NudgeFeed | null = null;

const loadForLeverage = (lev: number): LoadSize => (lev <= 1 ? "backpack" : lev <= 5 ? "cart" : "caravan");

export const gameStore = createStore<GameStore>()((set, get) => ({
  prices: {},
  history: {},
  maxLeverage: {},
  engine: null,
  selectedGood: null,
  trip: { side: "long", coins: 100, load: "backpack" },
  trader: { phase: "home", good: null, load: "backpack", side: "long" },
  stall: null,
  ending: null,
  debug: { enabled: false, offsets: {} },

  selectGood: (good) => {
    if (get().trader.phase !== "home") return; // one trip at a time
    set({ selectedGood: good });
  },

  setTrip: (patch) => set((s) => ({ trip: { ...s.trip, ...patch } })),

  sendTrader: async () => {
    const { selectedGood: good, trader, trip, maxLeverage } = get();
    const state = engine?.getState();
    if (!engine || !state || !good || trader.phase !== "home" || state.position) return;

    const leverage = effectiveLeverage(LOAD_SIZES[trip.load], maxLeverage[good] ?? LOAD_SIZES[trip.load]);
    set({ ending: null, trader: { phase: "walking-out", good, load: trip.load, side: trip.side } });
    try {
      // Paper: coins come straight from home. (Live: the Load coins dialog moves them first.)
      const shortfall = trip.coins - state.marketUsdc;
      if (state.mode === "paper" && shortfall > 0) await engine.loadCoins(shortfall);
      await engine.open({ good, side: trip.side, collateralUsdc: trip.coins, leverage });
    } catch {
      // The engine already put a plain-language message in state.error. Call the trader back.
      set({ trader: { ...get().trader, phase: "home", good: null } });
    }
  },

  packUp: async () => {
    if (!engine || get().trader.phase !== "at-stall") return;
    try {
      await engine.close(); // the engine subscription walks the trader home
    } catch {
      /* message is in state.error */
    }
  },

  setFirebreak: async (f) => {
    const p = engine?.getState().position;
    if (!engine || !p) return;
    try {
      await engine.setFirebreak(f == null ? null : stopPrice(p.side, p.entryPrice, p.leverage, f));
    } catch {
      /* message is in state.error */
    }
  },

  setBell: async (g) => {
    const p = engine?.getState().position;
    if (!engine || !p) return;
    try {
      await engine.setBell(g == null ? null : takeProfitPrice(p.side, p.entryPrice, p.leverage, g));
    } catch {
      /* message is in state.error */
    }
  },

  traderArrived: () => {
    const { trader } = get();
    if (trader.phase === "walking-out") {
      // The stall only opens once the fill is confirmed.
      const open = engine?.getState().position != null;
      set({ trader: { ...trader, phase: open ? "at-stall" : "walking-home" } });
    } else if (trader.phase === "walking-home") {
      set({ trader: { ...trader, phase: "home", good: null }, selectedGood: null });
    }
  },

  dismissEnding: () => set({ ending: null }),

  dismissError: () => {
    const e = get().engine;
    if (e) set({ engine: { ...e, error: null } });
  },

  resetPaper: () => {
    if (engine instanceof PaperEngine && !engine.getState().position) engine.reset();
  },

  nudge: (good, delta) => {
    if (!nudgeFeed) return;
    const next = delta == null ? 0 : nudgeFeed.offset(good) + delta;
    nudgeFeed.setOffset(good, next);
    set((s) => ({ debug: { ...s.debug, offsets: { ...s.debug.offsets, [good]: next } } }));
  },
}));

export const useGameStore = <T>(selector: (s: GameStore) => T) => useStore(gameStore, selector);

// --- wiring: price feed + engine -> store ---

const HISTORY_MS = 60_000;

function onEngineState(next: EngineState) {
  const s = gameStore.getState();
  const prev = s.engine;
  const patch: Partial<GameStore> = { engine: next };
  const pos = next.position;

  // Restored from a save with a stall already open: put the trader there.
  if (!prev && pos && s.trader.phase === "home") {
    patch.trader = { phase: "at-stall", good: pos.good, load: loadForLeverage(pos.leverage), side: pos.side };
  }

  // The position ended (pack up, bell, firebreak or fire): record it and walk home.
  const was = prev?.position;
  if (was && !pos && next.lastClose) {
    patch.ending = {
      reason: next.lastClose.reason,
      good: was.good,
      side: was.side,
      coinsIn: was.collateralUsdc,
      coinsOut: Math.max(0, was.collateralUsdc + next.lastClose.realizedPnl),
      realizedPnl: next.lastClose.realizedPnl,
      at: next.lastClose.at,
    };
    const phase = s.trader.phase;
    if (phase === "at-stall" || phase === "walking-out") patch.trader = { ...s.trader, phase: "walking-home" };
  }

  patch.stall = deriveStallView(pos, pos ? (s.prices[pos.good]?.change60s ?? 0) : 0);
  gameStore.setState(patch);
}

function onTick(t: PriceTick) {
  gameStore.setState((s) => {
    const h = [...(s.history[t.good] ?? []), { at: t.at, mark: t.mark }].filter((p) => t.at - p.at <= HISTORY_MS);
    return { prices: { ...s.prices, [t.good]: t }, history: { ...s.history, [t.good]: h } };
  });
}

let users = 0;
let teardown: (() => void) | null = null;

/** Start the price feed and the paper engine. Returns a stop function (ref-counted, client only). */
export function startGame(): () => void {
  users++;
  if (!teardown) {
    const live = new PhoenixPriceFeed({ apiUrl: process.env.NEXT_PUBLIC_PHOENIX_API_URL });
    const debug = new URLSearchParams(window.location.search).get("debug") === "1";
    nudgeFeed = debug ? new NudgeFeed(live) : null;
    const feed = nudgeFeed ?? live;
    gameStore.setState({ debug: { enabled: debug, offsets: {} } });
    const offs = GOODS.map((g) => feed.subscribe(g, onTick));
    GOODS.forEach((g) =>
      feed.getMaxLeverage(g).then(
        (m) => gameStore.setState((s) => ({ maxLeverage: { ...s.maxLeverage, [g]: m } })),
        () => {},
      ),
    );
    engine = new PaperEngine(feed);
    offs.push(engine.subscribe(onEngineState));
    teardown = () => {
      offs.forEach((off) => off());
      engine?.dispose();
      engine = null;
      nudgeFeed?.dispose();
      nudgeFeed = null;
      live.dispose();
    };
  }
  return () => {
    users--;
    if (users > 0 || !teardown) return;
    teardown();
    teardown = null;
  };
}
