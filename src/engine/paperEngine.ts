// Paper engine: an in-memory simulator on live Phoenix prices (SPEC.md "Paper engine").
// 1,000 paper USDC, instant load/take-home, fills at mark, no fees, m = 0.01.
// On every tick: update mark and PnL, then check bell, firebreak, liquidation, in that order.

import {
  bellHit,
  effectiveLeverage,
  firebreakHit,
  liqPrice,
  liquidationHit,
  pnl,
  positionSize,
} from "./math";
import {
  GOODS,
  type CloseReason,
  type EngineState,
  type Good,
  type OpenParams,
  type Position,
  type PriceFeed,
  type PriceTick,
  type TradingEngine,
} from "./types";

export const PAPER_START_USDC = 1_000;
export const PAPER_STORAGE_KEY = "bazaar.paper.v1";
const HEARTBEAT_MS = 1_000;

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

interface Saved {
  walletUsdc: number;
  marketUsdc: number;
  position: Position | null;
  lastClose: EngineState["lastClose"];
}

export interface PaperEngineOptions {
  storage?: Storage | null;
  now?: () => number;
}

const initialState = (): EngineState => ({
  mode: "paper",
  ready: false,
  busy: null,
  walletUsdc: PAPER_START_USDC,
  marketUsdc: 0,
  position: null,
  lastClose: null,
  error: null,
});

/** Round money to 1e-6 USDC so float dust never shows up as "0.0000001". */
const usdc = (x: number) => Math.round(x * 1e6) / 1e6;

export class PaperEngine implements TradingEngine {
  private state: EngineState = initialState();
  private readonly listeners = new Set<(s: EngineState) => void>();
  private readonly marks = new Map<Good, number>();
  private readonly unsubs: (() => void)[] = [];
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private readonly storage: Storage | null;
  private readonly now: () => number;

  constructor(
    private readonly feed: PriceFeed,
    opts: PaperEngineOptions = {},
  ) {
    this.storage = opts.storage === undefined ? defaultStorage() : opts.storage;
    this.now = opts.now ?? Date.now;
    this.restore();
    for (const good of GOODS) this.unsubs.push(feed.subscribe(good, (t) => this.onTick(t)));
    this.syncHeartbeat();

    // Another tab of the game (or /debug) saved a change: adopt it, so tabs never overwrite each other.
    if (typeof window !== "undefined" && this.storage && this.storage === defaultStorage()) {
      const onStorage = (e: StorageEvent) => {
        if (e.key === PAPER_STORAGE_KEY) this.reloadFromStorage();
      };
      window.addEventListener("storage", onStorage);
      this.unsubs.push(() => window.removeEventListener("storage", onStorage));
    }
  }

  /** Re-read the save (written by another tab) and keep the live mark. */
  reloadFromStorage() {
    this.restore();
    const p = this.state.position;
    const mark = p ? this.marks.get(p.good) : undefined;
    if (p && mark != null) {
      this.state = { ...this.state, position: { ...p, markPrice: mark, unrealizedPnl: pnl(p.side, p.size, p.entryPrice, mark) } };
    }
    this.syncHeartbeat();
    this.emit();
  }

  getState(): EngineState {
    return this.state;
  }

  subscribe(listener: (s: EngineState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  async loadCoins(amount: number): Promise<void> {
    this.check(amount > 0, "Enter how many coins to load.");
    this.check(amount <= this.state.walletUsdc + 1e-9, `You only have ${fmt(this.state.walletUsdc)} coins at home.`);
    this.set({ walletUsdc: usdc(this.state.walletUsdc - amount), marketUsdc: usdc(this.state.marketUsdc + amount), error: null });
  }

  async takeCoinsHome(amount: number): Promise<void> {
    this.check(amount > 0, "Enter how many coins to take home.");
    this.check(amount <= this.state.marketUsdc + 1e-9, `Only ${fmt(this.state.marketUsdc)} coins are free at the market.`);
    this.set({ walletUsdc: usdc(this.state.walletUsdc + amount), marketUsdc: usdc(this.state.marketUsdc - amount), error: null });
  }

  async open(params: OpenParams): Promise<void> {
    const { good, side, collateralUsdc } = params;
    this.check(!this.state.position, "Your trader is already at the market. Pack up first.");
    this.check(collateralUsdc > 0, "Load some coins on the trader first.");
    this.check(
      collateralUsdc <= this.state.marketUsdc + 1e-9,
      `Only ${fmt(this.state.marketUsdc)} coins are free at the market. Load more coins first.`,
    );
    const mark = this.marks.get(good);
    this.check(mark != null, `No ${good} price yet. Wait a second and try again.`);

    let maxLeverage: number;
    try {
      maxLeverage = await this.feed.getMaxLeverage(good);
    } catch (e) {
      return this.fail((e as Error).message);
    }
    this.check(
      params.leverage <= maxLeverage,
      `The ${good} market allows at most ${maxLeverage}x. Choose a smaller load.`,
    );
    this.check(!this.state.position, "Your trader is already at the market. Pack up first.");

    const leverage = effectiveLeverage(params.leverage, maxLeverage);
    const entry = this.marks.get(good)!;
    const position: Position = {
      good,
      side,
      collateralUsdc,
      leverage,
      size: positionSize(collateralUsdc, leverage, entry),
      entryPrice: entry,
      markPrice: entry,
      liqPrice: liqPrice(side, entry, leverage),
      unrealizedPnl: 0,
      stopPrice: null,
      takeProfitPrice: null,
      openedAt: this.now(),
    };
    this.set({ position, marketUsdc: usdc(this.state.marketUsdc - collateralUsdc), lastClose: null, error: null });
    this.syncHeartbeat();
  }

  async setFirebreak(price: number | null): Promise<void> {
    const p = this.requirePosition();
    if (price != null) {
      this.check(price > 0, "Pick a firebreak price above zero.");
      const ok = p.side === "long" ? price < p.markPrice : price > p.markPrice;
      this.check(ok, `The firebreak must be ${p.side === "long" ? "below" : "above"} the current price (${fmt(p.markPrice)}).`);
    }
    this.set({ position: { ...p, stopPrice: price }, error: null });
  }

  async setBell(price: number | null): Promise<void> {
    const p = this.requirePosition();
    if (price != null) {
      this.check(price > 0, "Pick a bell price above zero.");
      const ok = p.side === "long" ? price > p.markPrice : price < p.markPrice;
      this.check(ok, `The bell must be ${p.side === "long" ? "above" : "below"} the current price (${fmt(p.markPrice)}).`);
    }
    this.set({ position: { ...p, takeProfitPrice: price }, error: null });
  }

  async close(): Promise<void> {
    const p = this.requirePosition();
    this.settle(p, p.markPrice, "manual");
  }

  /** Paper only: restore 1,000 coins and clear everything. */
  reset() {
    this.state = { ...initialState(), ready: this.state.ready };
    this.syncHeartbeat();
    this.persist();
    this.emit();
  }

  dispose() {
    for (const off of this.unsubs.splice(0)) off();
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    this.listeners.clear();
  }

  // --- internals ---

  private onTick(t: PriceTick) {
    this.marks.set(t.good, t.mark);
    const p = this.state.position;
    if (!p || p.good !== t.good) {
      if (!this.state.ready) this.set({ ready: true }, false);
      return;
    }
    const mark = t.mark;
    const updated: Position = { ...p, markPrice: mark, unrealizedPnl: pnl(p.side, p.size, p.entryPrice, mark) };
    if (bellHit(p.side, mark, p.takeProfitPrice)) return this.settle(updated, p.takeProfitPrice!, "bell");
    if (firebreakHit(p.side, mark, p.stopPrice)) return this.settle(updated, p.stopPrice!, "firebreak");
    if (liquidationHit(p.side, mark, p.liqPrice)) return this.settle(updated, p.liqPrice, "liquidated");
    this.set({ position: updated, ready: true }, false); // ticks are not saved: the mark is live data
  }

  private settle(p: Position, exitPrice: number, reason: CloseReason) {
    const realizedPnl = reason === "liquidated" ? -p.collateralUsdc : usdc(pnl(p.side, p.size, p.entryPrice, exitPrice));
    const back = reason === "liquidated" ? 0 : Math.max(0, p.collateralUsdc + realizedPnl);
    this.set({
      position: null,
      marketUsdc: usdc(this.state.marketUsdc + back),
      lastClose: { reason, realizedPnl, at: this.now() },
      error: null,
    });
    this.syncHeartbeat();
  }

  private requirePosition(): Position {
    const p = this.state.position;
    this.check(p != null, "Your trader is at home. Send them to market first.");
    return p!;
  }

  /** Reject with a plain-language message and show it in the HUD. */
  private check(cond: boolean, message: string): asserts cond {
    if (!cond) this.fail(message);
  }

  private fail(message: string): never {
    this.set({ error: message }, false);
    throw new Error(message);
  }

  /** Spec: state is emitted at least once per second while a position is open. */
  private syncHeartbeat() {
    if (this.state.position && !this.heartbeat) {
      this.heartbeat = setInterval(() => this.emit(), HEARTBEAT_MS);
    } else if (!this.state.position && this.heartbeat) {
      clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
  }

  private set(patch: Partial<EngineState>, save = true) {
    this.state = { ...this.state, ...patch };
    if (save) this.persist();
    this.emit();
  }

  private emit() {
    for (const l of this.listeners) l(this.state);
  }

  private persist() {
    if (!this.storage) return;
    const { walletUsdc, marketUsdc, position, lastClose } = this.state;
    try {
      this.storage.setItem(PAPER_STORAGE_KEY, JSON.stringify({ walletUsdc, marketUsdc, position, lastClose } satisfies Saved));
    } catch {
      /* storage full or blocked: paper play still works, it just won't survive a reload */
    }
  }

  private restore() {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(PAPER_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as Partial<Saved>;
      if (typeof saved.walletUsdc !== "number" || typeof saved.marketUsdc !== "number") return;
      this.state = {
        ...this.state,
        walletUsdc: saved.walletUsdc,
        marketUsdc: saved.marketUsdc,
        position: saved.position ?? null,
        lastClose: saved.lastClose ?? null,
      };
    } catch {
      /* corrupt save: start fresh */
    }
  }
}

function defaultStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

const fmt = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: 2 });
