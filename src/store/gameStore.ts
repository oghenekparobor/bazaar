// The one store both the Phaser scene and the React HUD read (SPEC.md "Architecture").
// Scene and HUD never import an engine: they read state here and call actions here.

import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { PAPER_TAKER_FEE, bellAt, effectiveLeverage, slippageUsdc, stopLossFor } from "@/engine/math";
import { NudgeFeed } from "@/engine/nudgeFeed";
import { PaperEngine } from "@/engine/paperEngine";
import { PhoenixPriceFeed } from "@/engine/priceFeed";
import { GOODS, type EngineState, type Good, type Liquidity, type LiquidityLevel, type Mode, type Ohlc, type PartClose, type Position, type PriceFeed, type PriceTick, type Side, type Timeframe, type TradingEngine } from "@/engine/types";
import { VolatilityTracker, baselineOf, type Volatility, type VolatilityLevel } from "@/engine/volatility";
import { BUILDER } from "@/engine/builder";
import { sumParts } from "@/engine/resize";
import { RPC_URL } from "@/ui/rpc";
import { FARMS } from "@/game/farms";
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
  /** realizedPnl - fees - funding. */
  net: number;
  /** Shares sent home early: already inside the numbers above. */
  parts: PartClose[];
  at: number;
}

export interface GameStore {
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
  rates: Partial<Record<Good, { fee: number; funding: number; intervalSec: number; openInterest: number }>>;
  /** How deep each market is right now: rain on its farm. */
  liquidity: Partial<Record<Good, Liquidity>>;
  /** How jumpy each market is against its own normal: wind on its farm, a stampede for a burst. Never moves the danger. */
  volatility: Partial<Record<Good, Volatility>>;
  engine: EngineState | null;

  selectedGood: Good | null;
  /** The trade sheet's draft: side, coins, stack (leverage), stop loss as a share of the coins loaded, shield as a share of the entry price (null = off). */
  trip: { side: Side; coins: number; lev: number; stop: number | null; tp: number | null };
  crew: { phase: CrewPhase; good: Good | null; size: CrewSize; side: Side };
  /** The order the crew is carrying to the toll gate (set when Start is pressed, cleared when the engine answers). */
  opening: { good: Good; leverage: number; at: number } | null;
  /** What the scene draws at the open farm: buyer queue, cash stack, danger. null when no position. */
  farm: FarmView | null;
  /** The last finished trade, for the summary. */
  ending: Ending | null;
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
  setTrip(patch: Partial<GameStore["trip"]>): void;
  startHarvest(): Promise<void>;
  packUp(): Promise<void>;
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
  crewArrived(): void;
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

let engine: TradingEngine | null = null;
let engineOff: (() => void) | null = null;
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
const outAtMarket = () => gameStore.getState().crew.phase !== "home" || !!engine?.getState().position;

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
  engine: null,
  selectedGood: null,
  trip: { side: "long", coins: 25, lev: 1, stop: 0.5, tp: null },
  crew: { phase: "home", good: null, size: 1, side: "long" },
  opening: null,
  farm: null,
  ending: null,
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
    if (!engine) return false;
    try {
      await engine.takeCoinsHome(usdc);
      if (get().mode === "live") track("coins_taken_home", { amount_bucket: amountBucket(usdc) });
      return true;
    } catch {
      return false;
    }
  },

  selectGood: (good) => set({ selectedGood: good }),

  setTrip: (patch) => set((s) => ({ trip: { ...s.trip, ...patch } })),

  startHarvest: async () => {
    const { selectedGood: good, crew, trip, maxLeverage, prices } = get();
    const state = engine?.getState();
    if (!engine || !state || !good || crew.phase !== "home" || state.position) return;

    const leverage = effectiveLeverage(trip.lev, maxLeverage[good] ?? trip.lev);
    // The crew walks to the toll gate and waits there until the order fills (the island plays it).
    set({ ending: null, crew: { phase: "walking-out", good, size: crewForLeverage(leverage), side: trip.side }, opening: { good, leverage, at: Date.now() } });
    try {
      // Paper: coins come straight from home. (Live: the Load coins dialog moves them first.)
      const shortfall = trip.coins - state.marketUsdc;
      if (state.mode === "paper" && shortfall > 0) await engine.loadCoins(shortfall);
      await engine.open({ good, side: trip.side, collateralUsdc: trip.coins, leverage, expectedPrice: prices[good]?.mark });
      showToast("Through the toll gate", `${FARMS[good].name} · ${good} ${trip.side} ×${leverage}. Farmhands carry the goods to the storefront.`, "#fff6e3");
      // Stop loss and shield chosen on the trade sheet: placed together once the entry price is known.
      const p = engine.getState().position;
      if (p && (trip.stop != null || trip.tp != null)) {
        engine
          .setGuards(trip.stop == null ? null : stopLossFor(p, trip.stop), trip.tp == null ? null : bellAt(p.side, p.entryPrice, trip.tp))
          .catch(() => {}); // message is in state.error; the farm stays open without guards
      }
      if (engine.getState().position && get().crew.phase === "walking-out") set({ crew: { ...get().crew, phase: "at-farm" } });
    } catch {
      // The engine already put a plain-language message in state.error. The crew turns back at the gate.
      if (!engine?.getState().position) set({ crew: { ...get().crew, phase: "home", good: null } });
    } finally {
      set({ opening: null });
    }
  },

  packUp: async () => {
    const p = engine?.getState().position;
    if (!engine || !p || get().crew.phase !== "at-farm") return;
    try {
      await engine.close(get().prices[p.good]?.mark); // the engine subscription walks the crew home
    } catch {
      /* message is in state.error */
    }
  },

  addMargin: async (pct) => {
    const state = engine?.getState(), p = state?.position;
    if (!engine || !state || !p) return;
    const amount = Math.round(p.collateralUsdc * pct * 100) / 100;
    try {
      // Paper: coins come from home through the chest. Live: a new deposit from the wallet (the account is shared).
      const shortfall = amount - state.marketUsdc;
      if (state.mode === "paper" && shortfall > 0) await engine.loadCoins(shortfall);
      await engine.addMargin(amount);
      if (state.mode === "live" && wallet) noteMargin(wallet.address, amount, Date.now());
      showToast("Fence going up", `${amount.toFixed(2)} USDC added to the ${FARMS[p.good].name.toLowerCase()}'s margin. The burn-down price moved away.`, "#d9b57a");
    } catch {
      /* message is in state.error */
    }
  },

  addCrew: async (share) => {
    const p = engine?.getState().position;
    if (!engine || !p || engine.getState().busy || get().crew.phase !== "at-farm") return;
    set({ opening: { good: p.good, leverage: 1, at: Date.now() } }); // one farmhand sets off and waits at the gate
    try {
      await engine.addSize(p.size * share, get().prices[p.good]?.mark);
      const now = engine.getState().position;
      if (!now || now.size <= p.size) return;
      set((s) => ({ crew: { ...s.crew, size: crewForLeverage(now.leverage) } }));
      showToast("Extra crew on the way", `Size up to ${+now.size.toPrecision(4)} ${p.good}, now ×${now.leverage}. The burn-down price moved closer.`, "#fff6e3");
    } catch {
      /* message is in state.error; the farmhand turns back */
    } finally {
      set({ opening: null });
    }
  },

  sendPartHome: async (share) => {
    const p = engine?.getState().position;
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
    const p = engine?.getState().position;
    if (!engine || !p) return;
    try {
      await engine.setStopLoss(share == null ? null : stopLossFor(p, share));
    } catch {
      /* message is in state.error */
    }
  },

  setBell: async (pct) => {
    const p = engine?.getState().position;
    if (!engine || !p) return;
    try {
      await engine.setBell(pct == null ? null : bellAt(p.side, p.entryPrice, pct));
    } catch {
      /* message is in state.error */
    }
  },

  crewArrived: () => {
    const { crew } = get();
    if (crew.phase === "walking-home") set({ crew: { ...crew, phase: "home", good: null }, selectedGood: null });
  },

  dismissEnding: () => set({ ending: null }),

  dismissError: () => {
    const e = get().engine;
    if (e) set({ engine: { ...e, error: null } });
  },

  resetPaper: () => {
    if (engine instanceof PaperEngine && !engine.getState().position) engine.reset();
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


function onEngineState(next: EngineState) {
  const s = gameStore.getState();
  const prev = s.engine;
  const patch: Partial<GameStore> = { engine: next };
  const pos = next.position;

  // A farm already open when the engine starts (paper save, or a live position found on Phoenix): put the crew there.
  if (!prev?.position && pos && (s.crew.phase === "home" || s.crew.phase === "walking-home")) {
    patch.crew = { phase: "at-farm", good: pos.good, size: crewForLeverage(pos.leverage), side: pos.side };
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
      net,
      at: lc.at,
    };
    if (next.mode === "live" && wallet) noteEnding(wallet.address, was, patch.ending);
    endingToast(patch.ending);
    const phase = s.crew.phase;
    if (phase === "at-farm" || phase === "walking-out") patch.crew = { ...s.crew, phase: "walking-home" };
  }

  patch.farm = deriveFarmView(pos, pos ? (s.prices[pos.good]?.change60s ?? 0) : 0);
  gameStore.setState(patch);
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
      const now = gameStore.getState().ending;
      if (now?.at === e.at) gameStore.setState({ ending: { ...now, realizedPnl: t.priceResultUsdc, fees: t.feesUsdc, funding: t.fundingUsdc, net: t.netResultUsdc, coinsOut: e.reason === "liquidated" ? now.coinsOut : Math.max(0, now.coinsIn + t.netResultUsdc) } });
      return;
    }
  };
  void settle().catch(() => {}); // the summary keeps the engine's own figures
}

const sg = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(2)}`;

/** The design's toast for each ending; the summary panel follows once the crew is home. */
function endingToast(e: Ending) {
  const farm = FARMS[e.good].name;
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
/** Point the store at the engine for the current mode and wallet. Live without a wallet has none. */
function buildEngine() {
  const build = ++builds;
  engineOff?.();
  engineOff = null;
  engine?.dispose();
  engine = null;
  const { mode } = gameStore.getState();
  gameStore.setState({
    engine: null,
    needsSetup: false,
    ending: null,
    selectedGood: null,
    farm: null,
    opening: null,
    crew: { phase: "home", good: null, size: 1, side: "long" },
  });
  if (!liveFeed) return;
  if (mode === "paper") {
    attach(new PaperEngine(nudgeFeed ?? liveFeed, { builder: BUILDER, onEvent: (e) => writeEvent(e, e.type === "closed" ? copiedFrom(e.position) : null) }));
    return;
  }
  // The Live code is large and Paper never needs it: it loads when Live is chosen, before the wallet is ready.
  const feed = liveFeed, port = wallet;
  import("@/engine/phoenixEngine").then(
    ({ PhoenixEngine }) => {
      if (!port || build !== builds) return; // no wallet yet, or the mode or wallet changed while loading
      startNotes(port.address);
      attach(
        new PhoenixEngine(
          feed,
          { address: port.address, oneTap: port.oneTap, signTransaction: (tx) => (wallet ?? port).signTransaction(tx) },
          { apiUrl: process.env.NEXT_PUBLIC_PHOENIX_API_URL, rpcUrl: RPC_URL, builder: BUILDER },
        ),
      );
    },
    () => build === builds && showToast("Live trading did not load", "Check your connection and reload the page. Your position on Phoenix is not affected.", "#ff9a8a"),
  );
}

function attach(next: TradingEngine) {
  engine = next;
  engineOff = next.subscribe((s) => {
    onEngineState(s);
    syncSetup();
  });
}

function syncSetup() {
  const needs = !!engine?.needsSetup;
  if (gameStore.getState().needsSetup !== needs) gameStore.setState({ needsSetup: needs });
}

function applyMode(mode: Mode) {
  local()?.setItem(MODE_KEY, mode);
  // Live never uses simulated prices.
  if (mode === "live" && nudgeFeed) {
    for (const g of GOODS) nudgeFeed.setOffset(g, 0);
    gameStore.setState((s) => ({ debug: { ...s.debug, offsets: {}, liquidity: {}, wind: {}, burst: {} } }));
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
    gameStore.setState({ debug: { enabled: debug, offsets: {}, liquidity: {}, wind: {}, burst: {} } });
    const offs = GOODS.map((g) => feed.subscribe(g, onTick));
    GOODS.forEach((g) =>
      feed.getMaxLeverage(g).then(
        (m) => gameStore.setState((s) => ({ maxLeverage: { ...s.maxLeverage, [g]: m } })),
        () => {},
      ),
    );
    // Toll and rent rates for the trade sheet (refreshed every minute; Phoenix funding settles hourly).
    const loadRates = () =>
      GOODS.forEach((g) =>
        Promise.all([live.getTakerFeeRate?.(g) ?? null, live.getFunding?.(g) ?? null]).then(
          ([fee, f]) => gameStore.setState((s) => ({ rates: { ...s.rates, [g]: { fee: fee ?? PAPER_TAKER_FEE, funding: f?.rate ?? 0, intervalSec: f?.intervalSec ?? 3600, openInterest: f?.openInterest ?? 0 } } })),
          () => {},
        ),
      );
    loadRates();
    // Started one by one, after the first burst of requests, so Phoenix does not refuse them.
    GOODS.forEach((g, i) => {
      const start = setTimeout(() => offs.push(live.subscribeLiquidity(g, (l) => gameStore.setState((s) => ({ liquidity: { ...s.liquidity, [g]: l } })))), 1500 + i * 500);
      offs.push(() => clearTimeout(start));
    });
    // A normal day for each market (one request each, after the rest): what wind and stampedes are measured against.
    const loadDay = (g: Good) =>
      live.getOhlc(g, "1m", 1440).then(
        (cs) => {
          const base = baselineOf(cs);
          if (base && !trackers.has(g)) trackers.set(g, new VolatilityTracker(base, cs.slice(-5)));
        },
        () => {}, // no wind shown: never guess
      );
    GOODS.forEach((g, i) => {
      const start = setTimeout(() => void loadDay(g), 3500 + i * 700);
      offs.push(() => clearTimeout(start));
    });
    const ratesTimer = setInterval(loadRates, 60_000);
    liveFeed = live;
    // Paper is the default; a player who already chose Live (and saw the warning) comes back to Live.
    const saved = local()?.getItem(MODE_KEY) === "live" && local()?.getItem(WARNED_KEY) === "1" ? "live" : "paper";
    gameStore.setState({ mode: saved });
    buildEngine();
    offs.push(startReporter());
    teardown = () => {
      builds++; // drops a Live engine still loading
      clearInterval(ratesTimer);
      trackers.clear();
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
