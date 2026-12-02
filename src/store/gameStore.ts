// The one store both the Phaser scene and the React HUD read (SPEC.md "Architecture").
// Scene and HUD never import an engine: they read state here and call actions here.

import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { LOAD_SIZES, effectiveLeverage, stopPrice, takeProfitPrice, type LoadSize } from "@/engine/math";
import { NudgeFeed } from "@/engine/nudgeFeed";
import { PaperEngine } from "@/engine/paperEngine";
import { PhoenixEngine, type WalletPort } from "@/engine/phoenixEngine";
import { PhoenixPriceFeed } from "@/engine/priceFeed";
import { GOODS, type Candle, type EngineState, type Good, type Mode, type PriceFeed, type PriceTick, type Side, type TradingEngine } from "@/engine/types";
import { RPC_URL } from "@/ui/rpc";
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
  /** Paper (default) or Live. Live without a connected wallet has no engine yet. */
  mode: Mode;
  /** Connected wallet address (Live signs with it). */
  walletAddress: string | null;
  /** The one-time Live warning is up, waiting for the player's answer. */
  liveWarning: boolean;
  /** The Load coins dialog is open. */
  loadDialog: boolean;
  /** The watchtower chart is open. */
  watchtower: boolean;
  /** Live, first load: the wallet has no Phoenix account yet, so loading also sets it up. */
  needsSetup: boolean;
  /** Live marks per good. */
  prices: Partial<Record<Good, PriceTick>>;
  /** Last 60 s of marks per good, for the trip panel's sparkline. */
  history: Partial<Record<Good, { at: number; mark: number }[]>>;
  maxLeverage: Partial<Record<Good, number>>;
  engine: EngineState | null;

  selectedGood: Good | null;
  trip: { side: Side; coins: number; load: LoadSize };
  trader: { phase: TraderPhase; good: Good | null; load: LoadSize; side: Side };
  /** What the scene draws at the open stall: crowd, chest, flood. null when no position. */
  stall: StallView | null;
  /** The last finished trade, for the summary. */
  ending: Ending | null;
  /** ?debug=1 only: price offsets per good. Any non-zero offset means the HUD says "simulated price". */
  debug: { enabled: boolean; offsets: Partial<Record<Good, number>> };

  /** Flip Paper/Live. Blocked while the trader is out. The first switch to Live shows the warning. */
  setMode(mode: Mode): void;
  /** The player read the Live warning and goes on. */
  acceptLiveWarning(): void;
  dismissLiveWarning(): void;
  /** From the React wallet bridge: the connected wallet, or null. */
  setWallet(wallet: WalletPort | null): void;
  setLoadDialog(open: boolean): void;
  setWatchtower(open: boolean): void;
  /** One-minute closes for the watchtower chart (always the real Phoenix mark, never nudged). */
  getCandles(good: Good, minutes: number): Promise<Candle[]>;
  loadCoins(usdc: number): Promise<boolean>;
  takeCoinsHome(usdc: number): Promise<boolean>;
  selectGood(good: Good | null): void;
  setTrip(patch: Partial<GameStore["trip"]>): void;
  sendTrader(): Promise<void>;
  packUp(): Promise<void>;
  /** Gutter preset: share f of the loaded coins the player accepts losing (null removes it). */
  setGutter(f: number | null): Promise<void>;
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
let engineOff: (() => void) | null = null;
let nudgeFeed: NudgeFeed | null = null;
/** Raw Phoenix feed: the live engine never sees debug nudges. */
let liveFeed: PriceFeed | null = null;
let wallet: WalletPort | null = null;
/** The scene finished the walk while a live order was still confirming: open the stall when it lands. */
let arrivedWhileOpening = false;

const MODE_KEY = "bazaar.mode";
const WARNED_KEY = "bazaar.liveWarningSeen";
const local = () => {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
};
const outAtMarket = () => gameStore.getState().trader.phase !== "home" || !!engine?.getState().position;

const loadForLeverage = (lev: number): LoadSize => (lev <= 1 ? "backpack" : lev <= 5 ? "cart" : "caravan");

export const gameStore = createStore<GameStore>()((set, get) => ({
  mode: "paper",
  walletAddress: null,
  liveWarning: false,
  loadDialog: false,
  watchtower: false,
  needsSetup: false,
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

  setMode: (mode) => {
    if (mode === get().mode || outAtMarket()) return;
    if (mode === "live" && local()?.getItem(WARNED_KEY) !== "1") {
      set({ liveWarning: true });
      return;
    }
    applyMode(mode);
  },

  acceptLiveWarning: () => {
    local()?.setItem(WARNED_KEY, "1");
    set({ liveWarning: false });
    if (!outAtMarket()) applyMode("live");
  },

  dismissLiveWarning: () => set({ liveWarning: false }),

  setWallet: (w) => {
    const before = wallet?.address ?? null;
    wallet = w;
    if ((w?.address ?? null) === before) return; // same wallet, maybe a fresh signer: nothing to rebuild
    set({ walletAddress: w?.address ?? null });
    if (get().mode === "live") buildEngine();
  },

  setLoadDialog: (open) => set({ loadDialog: open }),

  setWatchtower: (open) => set({ watchtower: open }),

  getCandles: async (good, minutes) => (liveFeed ? liveFeed.getCandles(good, minutes) : []),

  loadCoins: async (usdc) => {
    if (!engine) return false;
    try {
      await engine.loadCoins(usdc);
      return true;
    } catch {
      return false; // message is in state.error
    } finally {
      syncSetup();
    }
  },

  takeCoinsHome: async (usdc) => {
    if (!engine) return false;
    try {
      await engine.takeCoinsHome(usdc);
      return true;
    } catch {
      return false;
    }
  },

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
    arrivedWhileOpening = false;
    try {
      // Paper: coins come straight from home. (Live: the Load coins dialog moves them first.)
      const shortfall = trip.coins - state.marketUsdc;
      if (state.mode === "paper" && shortfall > 0) await engine.loadCoins(shortfall);
      await engine.open({ good, side: trip.side, collateralUsdc: trip.coins, leverage });
      // Live: the fill confirmed after the trader reached the stall. Open it now.
      if (arrivedWhileOpening && get().trader.phase === "walking-out") set({ trader: { ...get().trader, phase: "at-stall" } });
    } catch {
      // The engine already put a plain-language message in state.error. Call the trader back.
      const phase = get().trader.phase;
      set({ trader: { ...get().trader, phase: arrivedWhileOpening && phase === "walking-out" ? "walking-home" : "home", good: arrivedWhileOpening ? get().trader.good : null } });
    } finally {
      arrivedWhileOpening = false;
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

  setGutter: async (f) => {
    const p = engine?.getState().position;
    if (!engine || !p) return;
    try {
      await engine.setGutter(f == null ? null : stopPrice(p.side, p.entryPrice, p.leverage, f));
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
      // The stall only opens once the fill is confirmed. Still waiting on the wallet or the chain: wait at the stall.
      const open = engine?.getState().position != null;
      if (!open && engine?.getState().busy) {
        arrivedWhileOpening = true;
        return;
      }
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

  // A stall already open when the engine starts (paper save, or a live position found on Phoenix): put the trader there.
  if (!prev?.position && pos && s.trader.phase === "home") {
    patch.trader = { phase: "at-stall", good: pos.good, load: loadForLeverage(pos.leverage), side: pos.side };
  }

  // The position ended (pack up, bell, gutter or flood): record it and walk home.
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

/** Point the store at the engine for the current mode and wallet. Live without a wallet has none. */
function buildEngine() {
  engineOff?.();
  engineOff = null;
  engine?.dispose();
  engine = null;
  arrivedWhileOpening = false;
  const { mode } = gameStore.getState();
  gameStore.setState({
    engine: null,
    needsSetup: false,
    ending: null,
    selectedGood: null,
    loadDialog: false,
    stall: null,
    trader: { phase: "home", good: null, load: "backpack", side: "long" },
  });
  if (!liveFeed) return;
  if (mode === "paper") {
    engine = new PaperEngine(nudgeFeed ?? liveFeed);
  } else if (wallet) {
    const port = wallet;
    engine = new PhoenixEngine(
      liveFeed,
      { address: port.address, signTransaction: (tx) => (wallet ?? port).signTransaction(tx) },
      { apiUrl: process.env.NEXT_PUBLIC_PHOENIX_API_URL, rpcUrl: RPC_URL },
    );
  }
  if (engine) engineOff = engine.subscribe((s) => {
    onEngineState(s);
    syncSetup();
  });
}

function syncSetup() {
  const needs = engine instanceof PhoenixEngine && engine.needsSetup;
  if (gameStore.getState().needsSetup !== needs) gameStore.setState({ needsSetup: needs });
}

function applyMode(mode: Mode) {
  local()?.setItem(MODE_KEY, mode);
  // Live never uses simulated prices.
  if (mode === "live" && nudgeFeed) {
    for (const g of GOODS) nudgeFeed.setOffset(g, 0);
    gameStore.setState((s) => ({ debug: { ...s.debug, offsets: {} } }));
  }
  gameStore.setState({ mode });
  buildEngine();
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
    liveFeed = live;
    // Paper is the default; a player who already chose Live (and saw the warning) comes back to Live.
    const saved = local()?.getItem(MODE_KEY) === "live" && local()?.getItem(WARNED_KEY) === "1" ? "live" : "paper";
    gameStore.setState({ mode: saved });
    buildEngine();
    teardown = () => {
      offs.forEach((off) => off());
      engineOff?.();
      engineOff = null;
      engine?.dispose();
      engine = null;
      liveFeed = null;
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
