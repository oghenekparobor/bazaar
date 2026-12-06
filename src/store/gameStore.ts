// The one store both the Phaser scene and the React HUD read (SPEC.md "Architecture").
// Scene and HUD never import an engine: they read state here and call actions here.

import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { PAPER_MAKER_FEE_RATE, PAPER_TAKER_FEE, bellAt, effectiveLeverage, slippageUsdc, stopLossFor } from "@/engine/math";
import { NudgeFeed } from "@/engine/nudgeFeed";
import { PaperEngine, PaperPurse } from "@/engine/paperEngine";
import { PhoenixPriceFeed } from "@/engine/priceFeed";
import { DEFAULT_ASSIGNMENTS, FARM_IDS, type EngineState, type FarmId, type Good, type Liquidity, type LiquidityLevel, type MarketInfo, type Mode, type Ohlc, type PartClose, type Position, type PriceFeed, type PriceTick, type Side, type Timeframe, type TradingEngine } from "@/engine/types";
import { VolatilityTracker, baselineOf, type Volatility, type VolatilityLevel } from "@/engine/volatility";
import { BUILDER } from "@/engine/builder";
import { sumParts } from "@/engine/resize";
import { RPC_URL } from "@/ui/rpc";
import { PLACES, farmIdOf, type Assigned } from "@/game/farms";
import { crewForLeverage, defenderOf, deriveFarmView, herd, type CrewSize, type FarmView } from "@/game/mapping";
import { noteMargin, saveNote, startNotes } from "@/records/notes";
import { writeEvent } from "@/records/paper";
import type { WalletSource } from "@/wallet/types";
import { amountBucket, track } from "@/analytics/product";
import { report, reportsFor, startReporter } from "@/analytics/report";
import { showToast } from "./uiStore";
import { worldStore } from "./worldStore";

/** Where the crew is. The scene animates between these; the store owns the truth. */
export type CrewPhase = "home" | "walking-out" | "at-farm" | "walking-home";

export interface Ending {
  farm: FarmId;
  reason: NonNullable<EngineState["lastClose"]>["reason"];
  good: Good;
  side: Side;
  coinsIn: number;
  coinsOut: number;
  /** Price result (entry to exit, bandits included). */
  realizedPnl: number;
  /** Gate tolls, open plus close. */
  fees: number;
  /** The Bazaar part of the tolls. */
  builderFees: number;
  /** Rent: positive paid, negative a rebate. */
  funding: number;
  /** Lost to bandits: already inside realizedPnl. */
  slippage: number;
  /** How it opened: "trap" or "went now", for the toll line. */
  openLiquidity?: Position["openLiquidity"];
  /** realizedPnl - fees - funding. */
  net: number;
  /** Shares sent home early: already inside the numbers above. */
  parts: PartClose[];
  at: number;
}

/** One farm: its own trade, with its own coins and crew. */
export interface FarmTrade {
  engine: EngineState | null;
  crew: { phase: CrewPhase; good: Good | null; size: CrewSize; side: Side };
  /** The order the crew is carrying to the toll gate (set when Start is pressed, cleared when the engine answers). */
  opening: { good: Good; leverage: number; at: number } | null;
  /** What the scene draws there: buyer queue, cash stack, danger. null when no position. */
  farm: FarmView | null;
  /** Its last finished trade, until the summary is dismissed. */
  ending: Ending | null;
}

/** engine, crew, opening and farm are those of the farm in focus, so a panel about "the trade" needs no farm. */
export interface GameStore extends FarmTrade {
  farms: Record<FarmId, FarmTrade>;
  focus: FarmId;
  /** The market behind each farm. */
  assigned: Assigned;
  /** Phoenix's live market list. Empty until it has loaded. */
  markets: MarketInfo[];
  /** Paper (default) or Live. Live without a connected wallet has no engine yet. */
  mode: Mode;
  /** Connected wallet address (Live signs with it). */
  walletAddress: string | null;
  /** The connected wallet signs without a popup per action. */
  oneTap: boolean;
  /** The one-time Live warning is up, waiting for the player's answer. */
  liveWarning: boolean;
  /** The watchtower chart is open. */
  watchtower: boolean;
  /** Market it was opened for (null: the open farm). */
  chartGood: Good | null;
  /** Live, first load: the wallet has no Phoenix account yet, so loading also sets it up. */
  needsSetup: boolean;
  /** Live marks per good. */
  prices: Partial<Record<Good, PriceTick>>;
  maxLeverage: Partial<Record<Good, number>>;
  /** Per market: taker fee rate (the toll) and the funding rate per interval (the rent), for the trade sheet's estimates. */
  rates: Partial<Record<Good, { fee: number; makerFee: number; funding: number; intervalSec: number; openInterest: number }>>;
  /** How deep each market is right now: rain on its farm. */
  liquidity: Partial<Record<Good, Liquidity>>;
  /** How jumpy each market is against its own normal: wind on its farm, a stampede for a burst. Never moves the danger. */
  volatility: Partial<Record<Good, Volatility>>;

  selectedGood: Good | null;
  /** The trade sheet's draft: side, coins, stack (leverage), stop loss as a share of the coins loaded, shield as a share of the entry price (null = off). */
  trip: { side: Side; coins: number; lev: number; stop: number | null; tp: number | null };
  /** ?debug=1 only: price offsets per good. Any non-zero offset means the HUD says "simulated price". */
  debug: { enabled: boolean; offsets: Partial<Record<Good, number>>; liquidity: Partial<Record<Good, LiquidityLevel>>; wind: Partial<Record<Good, VolatilityLevel>>; burst: Partial<Record<Good, Volatility["burst"]>> };

  /** Flip Paper/Live. Blocked while the crew is out. The first switch to Live shows the warning. */
  setMode(mode: Mode): void;
  /** The player read the Live warning and goes on. */
  acceptLiveWarning(): void;
  dismissLiveWarning(): void;
  /** From the React wallet bridge: the connected wallet, or null. */
  setWallet(wallet: WalletSource | null): void;
  setWatchtower(open: boolean, good?: Good): void;
  /** Candles for the lookout's chart (always the real Phoenix mark, never nudged). */
  getCandles(good: Good, timeframe: Timeframe, count: number): Promise<Ohlc[]>;
  loadCoins(usdc: number): Promise<boolean>;
  takeCoinsHome(usdc: number): Promise<boolean>;
  selectGood(good: Good | null): void;
  /** Show this farm's trade in the panels. */
  focusFarm(id: FarmId): void;
  /** Put another market behind a farm. Refused while the farm is working or the market is on another farm. */
  assignFarm(id: FarmId, good: Good): boolean;
  resetAssignments(): void;
  setTrip(patch: Partial<GameStore["trip"]>): void;
  startHarvest(): Promise<void>;
  /** Set a trap at `price` with the trip panel's coins, crew and guards (Paper only for now). */
  setTrap(price: number): Promise<boolean>;
  pickUpTrap(id?: FarmId): Promise<void>;
  packUp(id?: FarmId): Promise<void>;
  /** Every working farm, one after the other. */
  packUpAll(): Promise<void>;
  /** Fence: add a share of the first load (25 / 50 / 100%) to the open farm's margin. */
  addMargin(pct: number): Promise<void>;
  /** Extra crew: add a share of the current size. Part home: close a share and bank its result. */
  addCrew(share: number): Promise<void>;
  sendPartHome(share: number): Promise<void>;
  /** Stop loss preset: lose at most this share of the coins loaded (null removes it). */
  setStopLoss(share: number | null): Promise<void>;
  /** Bell preset: a move of share pct of the entry price in the position's favour (null removes it). */
  setBell(pct: number | null): Promise<void>;
  /** The crew is back home after a close (the island's walk home through the gate). */
  crewArrived(id: FarmId): void;
  dismissEnding(): void;
  dismissError(): void;
  resetPaper(): void;
  /** ?debug=1 only: shift a good's price by delta (e.g. -0.01), or back to live with null. */
  nudge(good: Good, delta: number | null): void;
  /** ?debug=1 only: force a market's liquidity level in the scene (null = real). */
  forceLiquidity(good: Good, level: LiquidityLevel | null): void;
  /** ?debug=1 only: force the wind (null = real), or play a five-second stampede. */
  forceWind(good: Good, level: VolatilityLevel | null): void;
  forceBurst(good: Good, direction: "up" | "down"): void;
  /** What a market order of `size` units would lose to slippage right now, in USDC. null when the book cannot be read. */
  slippageCost(good: Good, side: Side, size: number): Promise<number | null>;
}

let engines: Partial<Record<FarmId, TradingEngine>> = {};
let enginesOff: (() => void)[] = [];
/** The engine of the farm in focus. */
const focused = () => engines[gameStore.getState().focus];
let nudgeFeed: NudgeFeed | null = null;
/** Raw Phoenix feed: the live engine never sees debug nudges. */
let liveFeed: PriceFeed | null = null;
let wallet: WalletSource | null = null;

const MODE_KEY = "bazaar.mode";
const WARNED_KEY = "bazaar.liveWarningSeen";
const local = () => {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
};
/** The player has read the Live warning: once on this device, and once per visit with a one-tap wallet. */
let warnedVisit = false;
export const warnedLive = () => local()?.getItem(WARNED_KEY) === "1" && (!gameStore.getState().oneTap || warnedVisit);
const busyFarm = (f: FarmTrade) => f.crew.phase !== "home" || !!f.engine?.position || !!f.engine?.trap;
export const working = (s: GameStore) => FARM_IDS.filter((id) => s.farms[id].engine?.position);
export const anyBusy = (s: GameStore) => FARM_IDS.some((id) => busyFarm(s.farms[id]) || s.farms[id].engine?.busy);
const outAtMarket = () => FARM_IDS.some((id) => busyFarm(gameStore.getState().farms[id]));
/** Coins on every farm, and what they have made or lost so far. */
export const coinsOnFarms = (s: GameStore) =>
  working(s).reduce(
    (t, id) => {
      const p = s.farms[id].engine!.position!;
      return { coins: t.coins + p.collateralUsdc + p.addedMarginUsdc, net: t.net + p.netPnl };
    },
    { coins: 0, net: 0 },
  );
/** A farm can change market only while idle. */
export const canSwitch = (s: GameStore, id: FarmId) => !busyFarm(s.farms[id]) && !s.farms[id].engine?.busy;
export const marketOf = (s: GameStore, good: Good) => s.markets.find((m) => m.symbol === good);

const idleFarm = (): FarmTrade => ({ engine: null, crew: { phase: "home", good: null, size: 1, side: "long" }, opening: null, farm: null, ending: null });
const idleFarms = () => ({ lumber: idleFarm(), meat: idleFarm(), gold: idleFarm() });

/** The focused farm's part of the store. A finished trade is shown whichever farm it was on. */
const inFocus = (farms: GameStore["farms"], focus: FarmId) => ({
  farms,
  focus,
  ...farms[focus],
  ending: farms[focus].ending ?? FARM_IDS.map((id) => farms[id].ending).find((e) => e) ?? null,
});
const setFarm = (id: FarmId, patch: Partial<FarmTrade>) =>
  gameStore.setState((s) => inFocus({ ...s.farms, [id]: { ...s.farms[id], ...patch } }, s.focus));

const ASSIGNED_KEY = "bazaar.assignments.";
const assignedKey = () => ASSIGNED_KEY + (gameStore.getState().mode === "live" ? (wallet?.address ?? "none") : "paper");
function savedAssignments(): Assigned {
  try {
    const a = JSON.parse(local()?.getItem(assignedKey()) ?? "null") as Assigned | null;
    if (a && FARM_IDS.every((f) => typeof a[f] === "string" && a[f]) && new Set(FARM_IDS.map((f) => a[f])).size === FARM_IDS.length) return { lumber: a.lumber, meat: a.meat, gold: a.gold };
  } catch {
    /* unreadable: start from the defaults */
  }
  return { ...DEFAULT_ASSIGNMENTS };
}
function setAssigned(assigned: Assigned, save = true) {
  gameStore.setState({ assigned });
  watchMarkets();
  try {
    if (save) local()?.setItem(assignedKey(), JSON.stringify(assigned));
  } catch {
    /* no storage: kept until the page closes */
  }
}

/** Candles just loaded, so enlarging a chart does not load them again. */
const candleReads = new Map<string, { at: number; rows: Promise<Ohlc[]> }>();

export const gameStore = createStore<GameStore>()((set, get) => ({
  mode: "paper",
  walletAddress: null,
  oneTap: false,
  liveWarning: false,
  watchtower: false,
  chartGood: null,
  needsSetup: false,
  prices: {},
  maxLeverage: {},
  rates: {},
  liquidity: {},
  volatility: {},
  ...inFocus(idleFarms(), "gold"),
  assigned: { ...DEFAULT_ASSIGNMENTS },
  markets: [],
  selectedGood: null,
  trip: { side: "long", coins: 25, lev: 1, stop: 0.5, tp: null },
  debug: { enabled: false, offsets: {}, liquidity: {}, wind: {}, burst: {} },

  setMode: (mode) => {
    if (mode === get().mode || outAtMarket()) return;
    if (mode === "live" && !warnedLive()) {
      set({ liveWarning: true });
      return;
    }
    applyMode(mode);
  },

  acceptLiveWarning: () => {
    local()?.setItem(WARNED_KEY, "1");
    warnedVisit = true;
    set({ liveWarning: false });
    if (get().mode !== "live" && !outAtMarket()) applyMode("live");
  },

  dismissLiveWarning: () => set({ liveWarning: false }),

  setWallet: (w) => {
    const before = wallet;
    wallet = w;
    if (w?.address === before?.address && w?.kind === before?.kind) return; // same wallet, maybe a fresh signer: nothing to rebuild
    set({ walletAddress: w?.address ?? null, oneTap: !!w?.oneTap });
    if (get().mode === "live") buildEngine();
  },

  setWatchtower: (open, good) => set({ watchtower: open, chartGood: good ?? null }),

  getCandles: (good, timeframe, count) => {
    const key = `${good}-${timeframe}-${count}`, hit = candleReads.get(key);
    if (hit && Date.now() - hit.at < 20_000) return hit.rows;
    const rows = liveFeed?.getOhlc?.(good, timeframe, count, true) ?? Promise.reject(new Error("Prices are not connected yet."));
    candleReads.set(key, { at: Date.now(), rows });
    rows.catch(() => candleReads.delete(key));
    return rows;
  },

  loadCoins: async (usdc) => {
    const engine = focused();
    if (!engine) return false;
    const first = !!engine.needsSetup, live = get().mode === "live";
    try {
      await engine.loadCoins(usdc);
      if (live) track("coins_loaded", { amount_bucket: amountBucket(usdc), is_first: first });
      return true;
    } catch {
      return false; // message is in state.error
    } finally {
      syncSetup();
    }
  },

  takeCoinsHome: async (usdc) => {
    const engine = focused();
    if (!engine) return false;
    try {
      await engine.takeCoinsHome(usdc);
      if (get().mode === "live") track("coins_taken_home", { amount_bucket: amountBucket(usdc) });
      return true;
    } catch {
      return false;
    }
  },

  selectGood: (good) => {
    const id = farmIdOf(get().assigned, good);
    set({ selectedGood: good, ...(id && inFocus(get().farms, id)) });
  },

  focusFarm: (id) => set({ selectedGood: null, ...inFocus(get().farms, id) }),

  assignFarm: (id, good) => {
    const s = get(), from = s.assigned[id];
    if (good === from || farmIdOf(s.assigned, good) || !canSwitch(s, id)) return false;
    try {
      engines[id]?.assign(good);
    } catch {
      return false; // a trade opened at the same moment
    }
    setAssigned({ ...s.assigned, [id]: good });
    if (s.selectedGood === from) set({ selectedGood: good });
    track("farm_asset_switched", { farm: id, from, to: good });
    return true;
  },

  resetAssignments: () => {
    const s = get();
    if (!FARM_IDS.every((id) => canSwitch(s, id))) return;
    for (const id of FARM_IDS) engines[id]?.assign(DEFAULT_ASSIGNMENTS[id]);
    setAssigned({ ...DEFAULT_ASSIGNMENTS });
    set({ selectedGood: null });
  },

  setTrip: (patch) => set((s) => ({ trip: { ...s.trip, ...patch } })),

  startHarvest: async () => {
    const { selectedGood: good, assigned, farms, trip, maxLeverage, prices } = get(), id = farmIdOf(assigned, good);
    const engine = id && engines[id], state = engine?.getState();
    if (!engine || !state || !good || farms[id].crew.phase !== "home" || state.position) return;
    const f = PLACES[id];

    const leverage = effectiveLeverage(trip.lev, maxLeverage[good] ?? trip.lev);
    // The crew walks to the toll gate and waits there until the order fills (the island plays it).
    setFarm(id, { ending: null, crew: { phase: "walking-out", good, size: crewForLeverage(leverage, maxLeverage[good]), side: trip.side }, opening: { good, leverage, at: Date.now() } });
    try {
      // Paper: coins come straight from home. (Live: the Load coins dialog moves them first.)
      const shortfall = trip.coins - state.marketUsdc;
      if (state.mode === "paper" && shortfall > 0) await engine.loadCoins(shortfall);
      await engine.open({ good, side: trip.side, collateralUsdc: trip.coins, leverage, expectedPrice: prices[good]?.mark });
      showToast("Through the toll gate", `${f.name} · ${good} ${trip.side} ×${leverage}. Workers carry the goods to the storefront.`, "#fff6e3");
      // Stop loss and shield chosen on the trade sheet: placed together once the entry price is known.
      const p = engine.getState().position;
      if (p && (trip.stop != null || trip.tp != null)) {
        engine
          .setGuards(trip.stop == null ? null : stopLossFor(p, trip.stop), trip.tp == null ? null : bellAt(p.side, p.entryPrice, trip.tp))
          .catch(() => {}); // message is in state.error; the farm stays open without guards
      }
      const { crew } = get().farms[id];
      if (engine.getState().position && crew.phase === "walking-out") setFarm(id, { crew: { ...crew, phase: "at-farm" } });
    } catch {
      // The engine already put a plain-language message in state.error. The crew turns back at the gate.
      if (!engine.getState().position) setFarm(id, { crew: { ...get().farms[id].crew, phase: "home", good: null } });
    } finally {
      setFarm(id, { opening: null });
    }
  },

  setTrap: async (price) => {
    const { selectedGood: good, assigned, trip, maxLeverage } = get(), id = farmIdOf(assigned, good);
    const engine = id && engines[id], state = engine?.getState();
    if (!id || !engine?.setTrap || !state || !good || state.position || state.trap) return false;
    const leverage = effectiveLeverage(trip.lev, maxLeverage[good] ?? trip.lev), size = (trip.coins * leverage) / price;
    try {
      const shortfall = trip.coins - state.marketUsdc;
      if (state.mode === "paper" && shortfall > 0) await engine.loadCoins(shortfall);
      await engine.setTrap({
        good,
        side: trip.side,
        price,
        collateralUsdc: trip.coins,
        leverage,
        // Guards are set from the trap's price, where the trade would start.
        stopPrice: trip.stop == null ? null : stopLossFor({ side: trip.side, entryPrice: price, size, collateralUsdc: trip.coins }, trip.stop),
        takeProfitPrice: trip.tp == null ? null : bellAt(trip.side, price, trip.tp),
      });
      showToast("Trap set", `${PLACES[id].name} · ${good} ${trip.side} at ${price.toPrecision(6)}. ${trip.coins} coins are reserved until it springs or you pick it up.`, "#ffe08a");
      return true;
    } catch {
      return false; // the message is in state.error
    }
  },

  pickUpTrap: async (id = get().focus) => {
    try {
      await engines[id]?.pickUpTrap?.();
    } catch {
      /* message is in state.error */
    }
  },

  packUp: async (id = get().focus) => {
    const engine = engines[id], p = engine?.getState().position;
    if (!engine || !p || get().farms[id].crew.phase !== "at-farm") return;
    try {
      await engine.close(get().prices[p.good]?.mark); // the engine subscription walks the crew home
    } catch {
      /* message is in state.error */
    }
  },

  packUpAll: async () => {
    for (const id of working(get())) await get().packUp(id);
  },

  addMargin: async (pct) => {
    const engine = focused(), state = engine?.getState(), p = state?.position;
    if (!engine || !state || !p) return;
    const amount = Math.round(p.collateralUsdc * pct * 100) / 100;
    try {
      // Paper: coins come from home through the chest. Live: a new deposit from the wallet (the account is shared).
      const shortfall = amount - state.marketUsdc;
      if (state.mode === "paper" && shortfall > 0) await engine.loadCoins(shortfall);
      await engine.addMargin(amount);
      if (state.mode === "live" && wallet) noteMargin(wallet.address, amount, Date.now());
      showToast("Fence going up", `${amount.toFixed(2)} USDC added to this farm's margin. The burn-down price moved away.`, "#d9b57a");
    } catch {
      /* message is in state.error */
    }
  },

  addCrew: async (share) => {
    const id = get().focus, engine = engines[id], p = engine?.getState().position;
    if (!engine || !p || engine.getState().busy || get().crew.phase !== "at-farm") return;
    setFarm(id, { opening: { good: p.good, leverage: 1, at: Date.now() } }); // one worker sets off and waits at the gate
    try {
      await engine.addSize(p.size * share, get().prices[p.good]?.mark);
      const now = engine.getState().position;
      if (!now || now.size <= p.size) return;
      setFarm(id, { crew: { ...get().farms[id].crew, size: crewForLeverage(now.leverage, get().maxLeverage[p.good]) } });
      showToast("Extra crew on the way", `Size up to ${+now.size.toPrecision(4)} ${p.good}, now ×${now.leverage}. The burn-down price moved closer.`, "#fff6e3");
    } catch {
      /* message is in state.error; the worker turns back */
    } finally {
      setFarm(id, { opening: null });
    }
  },

  sendPartHome: async (share) => {
    const engine = focused(), p = engine?.getState().position;
    if (!engine || !p || engine.getState().busy || get().crew.phase !== "at-farm") return;
    try {
      await engine.closePart(share, get().prices[p.good]?.mark);
      const parts = engine.getState().position?.partsClosed, part = parts?.at(-1);
      if (part && parts!.length > (p.partsClosed?.length ?? 0)) showToast("Part sent home", `${part.backUsdc.toFixed(2)} USDC banked (${sg(part.backUsdc - part.stakeUsdc)}). The rest keeps working.`, "#7fd88f");
    } catch {
      /* message is in state.error */
    }
  },

  setStopLoss: async (share) => {
    const engine = focused(), p = engine?.getState().position;
    if (!engine || !p) return;
    try {
      await engine.setStopLoss(share == null ? null : stopLossFor(p, share));
    } catch {
      /* message is in state.error */
    }
  },

  setBell: async (pct) => {
    const engine = focused(), p = engine?.getState().position;
    if (!engine || !p) return;
    try {
      await engine.setBell(pct == null ? null : bellAt(p.side, p.entryPrice, pct));
    } catch {
      /* message is in state.error */
    }
  },

  crewArrived: (id) => {
    const { crew } = get().farms[id];
    if (crew.phase === "walking-home") setFarm(id, { crew: { ...crew, phase: "home", good: null } });
  },

  dismissEnding: () => {
    const e = get().ending;
    if (e) setFarm(e.farm, { ending: null });
  },

  dismissError: () => {
    for (const id of FARM_IDS) {
      const { engine } = get().farms[id];
      if (engine?.error) setFarm(id, { engine: { ...engine, error: null } });
    }
  },

  resetPaper: () => {
    const engine = focused();
    if (engine instanceof PaperEngine && !outAtMarket()) engine.reset();
  },

  forceLiquidity: (good, level) => set((s) => ({ debug: { ...s.debug, liquidity: { ...s.debug.liquidity, [good]: level ?? undefined } } })),

  forceWind: (good, level) => set((s) => ({ debug: { ...s.debug, wind: { ...s.debug.wind, [good]: level ?? undefined } } })),

  forceBurst: (good, direction) => {
    const play = (b: Volatility["burst"]) => set((s) => ({ debug: { ...s.debug, burst: { ...s.debug.burst, [good]: b } } }));
    play({ direction, movePct: 0.009, since: Date.now() });
    setTimeout(() => play(null), 5000);
  },

  slippageCost: async (good, side, size) => {
    const mark = get().prices[good]?.mark;
    const fill = await (nudgeFeed ?? liveFeed)?.estimateFill?.(good, side, size).catch(() => null);
    return mark && fill ? slippageUsdc(side === "long", mark, fill, size) : null;
  },

  nudge: (good, delta) => {
    if (!nudgeFeed) return;
    const next = delta == null ? 0 : nudgeFeed.offset(good) + delta;
    nudgeFeed.setOffset(good, next);
    set((s) => ({ debug: { ...s.debug, offsets: { ...s.debug.offsets, [good]: next } } }));
  },
}));

/** The level the scene and panels show for a market. */
export const levelOf = (s: GameStore, good: Good): LiquidityLevel => s.debug.liquidity[good] ?? s.liquidity[good]?.level ?? "unknown";

/** Volatility as shown: debug may force it. null until the market's normal day is known. */
export const windOf = (s: GameStore, good: Good): VolatilityLevel | null => s.debug.wind[good] ?? s.volatility[good]?.level ?? null;
export const burstOf = (s: GameStore, good: Good) => s.debug.burst[good] ?? s.volatility[good]?.burst ?? null;

/** The market the island's weather follows: the open farm, or the one being looked at. */
export const focusGood = (s: GameStore): Good | null => s.engine?.position?.good ?? s.selectedGood;

export const useGameStore = <T>(selector: (s: GameStore) => T) => useStore(gameStore, selector);

// --- wiring: price feed + engine -> store ---


function onEngineState(id: FarmId, next: EngineState) {
  const all = gameStore.getState(), s = all.farms[id];
  const prev = s.engine;
  const patch: Partial<FarmTrade> = { engine: next };
  const pos = next.position, max = pos ? all.maxLeverage[pos.good] : undefined;

  // The open trade decides what is behind the farm, whatever was saved. The farm that had that market takes this one's.
  if (pos && pos.good !== all.assigned[id]) {
    const had = farmIdOf(all.assigned, pos.good), mine = all.assigned[id];
    if (!had || canSwitch(all, had)) {
      if (had) engines[had]?.assign(mine);
      setAssigned({ ...all.assigned, ...(had && { [had]: mine }), [id]: pos.good });
    }
  }

  // A farm already open when the engine starts (paper save, or a live position found on Phoenix): put the crew there.
  if (!prev?.position && pos && (s.crew.phase === "home" || s.crew.phase === "walking-home")) {
    patch.crew = { phase: "at-farm", good: pos.good, size: crewForLeverage(pos.leverage, max), side: pos.side };
  }

  // A trap sprang: the crew sets off and goes straight through the gate (the fill is already in).
  if (prev?.trap && !next.trap && pos && !prev.position) {
    patch.opening = { good: pos.good, leverage: pos.leverage, at: Date.now() };
    patch.ending = null;
    showToast("The trap sprang", `${PLACES[id].name} · ${pos.good} ${pos.side} at ${pos.entryPrice.toPrecision(6)}. The smaller trap toll, no bandits.`, "#ffe08a");
    setTimeout(() => setFarm(id, { opening: null }), 1500);
  }

  // A Live trade opened here: note what Phoenix will not know about it.
  if (next.mode === "live" && wallet && !prev?.position && pos && s.opening?.good === pos.good)
    saveNote(wallet.address, { good: pos.good, side: pos.side, openedAt: pos.openedAt, leverage: pos.leverage, stakeUsdc: pos.collateralUsdc, copiedFrom: null });

  if (wallet && next.mode === "live") {
    const trade = pos ?? prev?.position;
    report(reportsFor(prev, next, wallet, s.crew.size, trade ? copiedFrom(trade) : null));
  }

  // The position ended (pack up, bell, stop loss or liquidation): record it and walk home.
  const was = prev?.position;
  if (was && !pos && next.lastClose) {
    const lc = next.lastClose, stake = lc.stakeUsdc || was.collateralUsdc + was.addedMarginUsdc;
    const net = lc.realizedPnl - lc.feesPaid - lc.fundingPaid;
    patch.ending = {
      farm: id,
      reason: lc.reason,
      good: was.good,
      side: was.side,
      coinsIn: stake,
      coinsOut: lc.reason === "liquidated" ? sumParts(lc.partsClosed).back : Math.max(0, stake + net),
      parts: lc.partsClosed ?? [],
      realizedPnl: lc.realizedPnl,
      fees: lc.feesPaid,
      builderFees: lc.builderFeesPaid,
      funding: lc.fundingPaid,
      slippage: lc.slippageUsdc,
      openLiquidity: was.openLiquidity,
      net,
      at: lc.at,
    };
    if (next.mode === "live" && wallet) noteEnding(wallet.address, was, patch.ending);
    endingToast(patch.ending);
    const phase = s.crew.phase;
    if (phase === "at-farm" || phase === "walking-out") patch.crew = { ...s.crew, phase: "walking-home" };
  }

  patch.farm = deriveFarmView(pos, pos ? (all.prices[pos.good]?.change60s ?? 0) : 0, max);
  setFarm(id, patch);
}

/** Who the open trade was copied from, if it was. */
function copiedFrom(p: Pick<Position, "good" | "side">): string | null {
  const { copiedFrom: kept, draft } = worldStore.getState(), c = kept ?? draft; // the draft becomes copiedFrom once the order is through
  return c && c.good === p.good && c.side === p.side ? c.authority : null;
}

/** A Live trade ended: finish its note, then take the final figures from Phoenix, so the summary and the Town hall agree. */
function noteEnding(address: string, was: Position, e: Ending) {
  // Phoenix counts the builder fee inside its own fee only on a triggered close.
  const triggered = e.reason === "bell" || e.reason === "stopLoss";
  const note = {
    good: was.good,
    side: was.side,
    openedAt: was.openedAt,
    leverage: was.leverage,
    stakeUsdc: e.coinsIn,
    copiedFrom: copiedFrom(was),
    closedAt: e.at,
    slippageUsdc: e.slippage,
    extraFeesUsdc: triggered ? (was.builderFeesPaid ?? 0) + sumParts(was.partsClosed).builder : e.builderFees,
    guarded: was.stopPrice != null,
    netUsdc: e.net,
  };
  saveNote(address, note);
  const settle = async () => {
    const records = new (await import("@/records/phoenix")).PhoenixRecords(address);
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r, 2500 * (i + 1)));
      const t = await records.justClosed(was.good, was.side, e.at).catch(() => null);
      if (!t) continue;
      saveNote(address, { ...note, netUsdc: t.netResultUsdc });
      const now = gameStore.getState().farms[e.farm].ending;
      if (now?.at === e.at) setFarm(e.farm, { ending: { ...now, realizedPnl: t.priceResultUsdc, fees: t.feesUsdc, funding: t.fundingUsdc, net: t.netResultUsdc, coinsOut: e.reason === "liquidated" ? now.coinsOut : Math.max(0, now.coinsIn + t.netResultUsdc) } });
      return;
    }
  };
  void settle().catch(() => {}); // the summary keeps the engine's own figures
}

const sg = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(2)}`;

/** The design's toast for each ending; the summary panel follows once the crew is home. */
function endingToast(e: Ending) {
  const farm = PLACES[e.farm].name;
  if (e.reason === "liquidated") showToast("Burned down", `The ${farm.toLowerCase()} burned down. Lost ${e.coinsIn.toFixed(2)} USDC (liquidated).`, "#ff9a8a");
  else if (e.reason === "stopLoss") showToast(`${herd(defenderOf(e.side))} held the line`, `${farm} packed up · ${sg(e.net)} USDC after costs (stop-loss hit)`, "#f6ecd2");
  else if (e.reason === "bell") showToast("The shield held!", `${farm} packed up · ${sg(e.net)} USDC after costs (take-profit hit)`, "#f2c14e");
  else
    showToast(
      e.net >= 0 ? "Packed up with a profit" : "Packed up at a loss",
      `${farm} · ${sg(e.net)} USDC after costs · ${e.coinsOut.toFixed(2)} back in the chest (position closed)`,
      e.net >= 0 ? "#7fd88f" : "#ff9a8a",
    );
}

const trackers = new Map<Good, VolatilityTracker>();

function onTick(t: PriceTick) {
  const v = trackers.get(t.good)?.push(t.at, t.mark);
  gameStore.setState((s) => ({ prices: { ...s.prices, [t.good]: t }, ...(v && { volatility: { ...s.volatility, [t.good]: v } }) }));
}

let builds = 0;
/** Point the store at the engines for the current mode and wallet, one per farm. Live without a wallet has none. */
function buildEngine() {
  const build = ++builds;
  dropEngines();
  gameStore.setState({ needsSetup: false, selectedGood: null, ...inFocus(idleFarms(), gameStore.getState().focus) });
  if (!liveFeed) return;
  setAssigned(savedAssignments(), false);
  const { mode, assigned } = gameStore.getState();
  if (mode === "paper") {
    const purse = new PaperPurse();
    for (const farm of FARM_IDS)
      attach(farm, new PaperEngine(nudgeFeed ?? liveFeed, { farm, purse, good: assigned[farm], builder: BUILDER, onEvent: (e) => writeEvent(e, e.type === "closed" ? copiedFrom(e.position) : null) }));
    return;
  }
  // The Live code is large and Paper never needs it: it loads when Live is chosen, before the wallet is ready.
  const feed = liveFeed, port = wallet;
  import("@/engine/phoenixEngine").then(
    ({ PhoenixAccount, PhoenixEngine }) => {
      if (!port || build !== builds) return; // no wallet yet, or the mode or wallet changed while loading
      startNotes(port.address);
      const account = new PhoenixAccount();
      for (const farm of FARM_IDS)
        attach(
          farm,
          new PhoenixEngine(
            feed,
            { address: port.address, oneTap: port.oneTap, signTransaction: (tx) => (wallet ?? port).signTransaction(tx) },
            { farm, account, good: gameStore.getState().assigned[farm], apiUrl: process.env.NEXT_PUBLIC_PHOENIX_API_URL, rpcUrl: RPC_URL, builder: BUILDER },
          ),
        );
    },
    () => build === builds && showToast("Live trading did not load", "Check your connection and reload the page. Your position on Phoenix is not affected.", "#ff9a8a"),
  );
}

function dropEngines() {
  enginesOff.forEach((off) => off());
  enginesOff = [];
  for (const id of FARM_IDS) engines[id]?.dispose();
  engines = {};
}

function attach(id: FarmId, next: TradingEngine) {
  engines[id] = next;
  let first = true;
  enginesOff.push(
    next.subscribe((s) => {
      onEngineState(id, s);
      // A trade already open when the game starts is the one to show, unless the player already chose a farm
      // (a copy from the World lands on another farm before this engine has loaded: taking focus would empty its sheet).
      const g = gameStore.getState();
      if (first && s.position && !g.engine?.position && !g.selectedGood && !worldStore.getState().draft) g.focusFarm(id);
      if (s.ready) first = false;
      syncSetup();
    }),
  );
}

function syncSetup() {
  const needs = !!focused()?.needsSetup;
  if (gameStore.getState().needsSetup !== needs) gameStore.setState({ needsSetup: needs });
}

function applyMode(mode: Mode) {
  local()?.setItem(MODE_KEY, mode);
  // Live never uses simulated prices.
  if (mode === "live" && nudgeFeed) {
    for (const g of Object.keys(gameStore.getState().debug.offsets)) nudgeFeed.setOffset(g, 0);
    gameStore.setState((s) => ({ debug: { ...s.debug, offsets: {}, liquidity: {}, wind: {}, burst: {} } }));
  }
  gameStore.setState({ mode });
  buildEngine();
}

// --- the markets behind the farms: price, limits, rates, depth and a normal day for each ---

const watched = new Map<Good, () => void>();

function watchMarkets() {
  const want = Object.values(gameStore.getState().assigned);
  for (const [g, stop] of watched) {
    if (want.includes(g)) continue;
    stop();
    watched.delete(g);
  }
  want.forEach((g, i) => !watched.has(g) && liveFeed && watched.set(g, watchMarket(g, liveFeed, i)));
}

function watchMarket(g: Good, live: PriceFeed, i: number) {
  const feed = nudgeFeed ?? live, offs = [feed.subscribe(g, onTick)];
  let stopped = false;
  const later = (ms: number, fn: () => void) => {
    const t = setTimeout(fn, ms);
    offs.push(() => clearTimeout(t));
  };
  feed.getMaxLeverage(g).then(
    (m) => gameStore.setState((s) => ({ maxLeverage: { ...s.maxLeverage, [g]: m } })),
    () => {},
  );
  // Toll and rent rates for the trade sheet (refreshed every minute; Phoenix funding settles hourly).
  const loadRates = () =>
    Promise.all([live.getTakerFeeRate?.(g) ?? null, live.getFunding?.(g) ?? null, live.getMakerFeeRate?.(g) ?? null]).then(
      ([fee, f, maker]) => gameStore.setState((s) => ({ rates: { ...s.rates, [g]: { fee: fee ?? PAPER_TAKER_FEE, makerFee: maker ?? PAPER_MAKER_FEE_RATE, funding: f?.rate ?? 0, intervalSec: f?.intervalSec ?? 3600, openInterest: f?.openInterest ?? 0 } } })),
      () => {},
    );
  void loadRates();
  const ratesTimer = setInterval(loadRates, 60_000);
  offs.push(() => clearInterval(ratesTimer));
  // Started one by one, after the first burst of requests, so Phoenix does not refuse them.
  later(1500 + i * 500, () => {
    const off = live.subscribeLiquidity?.(g, (l) => gameStore.setState((s) => ({ liquidity: { ...s.liquidity, [g]: l } })));
    if (off) offs.push(off);
  });
  // A normal day for the market (one request, after the rest): what wind and stampedes are measured against.
  later(3500 + i * 700, () =>
    live.getOhlc?.(g, "1m", 1440).then(
      (cs) => {
        const base = baselineOf(cs);
        if (base && !stopped) trackers.set(g, new VolatilityTracker(base, cs.slice(-5)));
      },
      () => {}, // no wind shown: never guess
    ),
  );
  return () => {
    stopped = true;
    trackers.delete(g);
    offs.forEach((off) => off());
  };
}

const MARKETS_MS = 10 * 60_000;

/** The live market list. A farm whose market was taken off the exchange goes back to its own. */
async function loadMarkets() {
  const markets = await liveFeed?.listMarkets?.().catch(() => null);
  if (!markets?.length || !liveFeed) return;
  gameStore.setState({ markets });
  const { assigned } = gameStore.getState();
  if (FARM_IDS.some((f) => !markets.some((m) => m.symbol === assigned[f]))) gameStore.getState().resetAssignments();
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
    gameStore.setState({ debug: { enabled: debug, offsets: {}, liquidity: {}, wind: {}, burst: {} } });
    liveFeed = live;
    // Paper is the default; a player who already chose Live (and saw the warning) comes back to Live.
    const saved = local()?.getItem(MODE_KEY) === "live" && local()?.getItem(WARNED_KEY) === "1" ? "live" : "paper";
    gameStore.setState({ mode: saved });
    buildEngine();
    void loadMarkets();
    const marketsTimer = setInterval(() => void loadMarkets(), MARKETS_MS);
    const offs = [startReporter(), () => clearInterval(marketsTimer)];
    teardown = () => {
      builds++; // drops a Live engine still loading
      offs.forEach((off) => off());
      watched.forEach((stop) => stop());
      watched.clear();
      dropEngines();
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
