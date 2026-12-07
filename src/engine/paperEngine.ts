// Paper engine: an in-memory simulator on live Phoenix prices (SPEC.md "Paper engine", SPEC-ADDONS.md).
// One engine holds one farm's trade, with its own coins. The engines share a purse: coins at home and coins at market.
// 1,000 paper USDC, instant load/take-home, m = 0.01.
// Costs are simulated from live Phoenix data: the fee (taker fee), slippage (from walking the public book)
// and rent (funding, collected every RENT_VISIT_SEC). Added margin moves the liquidation line.
// On every tick: update mark and PnL, then check bell, stop loss, liquidation, in that order.

import { closeReason, legacyMargin } from "./legacy";
import {
  PAPER_MAKER_FEE_RATE,
  PAPER_TAKER_FEE,
  liqPrice,
  trapHit,
  RENT_VISIT_SEC,
  bellHit,
  effectiveLeverage,
  feeOf,
  fundingOf,
  stopHit,
  liqFromMargin,
  liquidationHit,
  marginOf,
  netPnl,
  opposite,
  pnl,
  rentPerHour,
  slippageBps,
  slippageUsdc,
} from "./math";
import {
  DEFAULT_ASSIGNMENTS,
  FARM_IDS,
  type CloseReason,
  type EngineState,
  type FarmId,
  type FillReceipt,
  type Good,
  type LastClose,
  type LedgerEvent,
  type OpenParams,
  type Position,
  type PriceFeed,
  type PriceTick,
  type RentState,
  type Side,
  type TradingEngine,
  type Trap,
  type TrapParams,
} from "./types";
import { NO_BUILDER, builderFee, type BuilderConfig } from "./builder";
import { checkGuards } from "./guards";
import { grown, shrunk, sumParts } from "./resize";

export const PAPER_START_USDC = 1_000;
export const PAPER_STORAGE_KEY = "bazaar.paper.v1";
const HEARTBEAT_MS = 1_000;
const FUNDING_REFRESH_MS = 60_000;

type Fees = Pick<FillReceipt, "feeUsdc" | "exchangeFeeUsdc" | "builderFeeUsdc" | "liquidity" | "feeRate">;
type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

interface FarmSave {
  position: Position | null;
  trap?: Trap | null;
  lastClose: EngineState["lastClose"];
  /** Rent collector clock: when he last came and when he comes next (ms). */
  rentLastAt?: number;
  rentNextAt?: number;
}

/** Saves from before SPEC-UPDATE-1.md hold one trade at the top level. */
interface Saved extends Partial<FarmSave> {
  walletUsdc: number;
  marketUsdc: number;
  farms?: Partial<Record<FarmId, FarmSave>>;
}

/** The coins every farm shares, and the one save they are all kept in. */
export class PaperPurse {
  walletUsdc = PAPER_START_USDC;
  marketUsdc = 0;
  farms: Partial<Record<FarmId, FarmSave>> = {};
  readonly engines = new Set<PaperEngine>();
  private off = () => {};

  constructor(readonly storage: Storage | null = defaultStorage()) {
    this.load();
    // Another tab of the game (or /debug) saved a change: adopt it, so tabs never overwrite each other.
    if (typeof window !== "undefined" && storage && storage === defaultStorage()) {
      const onStorage = (e: StorageEvent) => {
        if (e.key !== PAPER_STORAGE_KEY) return;
        this.load();
        for (const x of this.engines) x.reloadFromPurse();
      };
      window.addEventListener("storage", onStorage);
      this.off = () => window.removeEventListener("storage", onStorage);
    }
  }

  load() {
    try {
      const saved = JSON.parse(this.storage?.getItem(PAPER_STORAGE_KEY) ?? "null") as Partial<Saved> | null;
      if (typeof saved?.walletUsdc !== "number" || typeof saved.marketUsdc !== "number") return;
      this.walletUsdc = saved.walletUsdc;
      this.marketUsdc = saved.marketUsdc;
      const { position = null, lastClose = null, rentLastAt, rentNextAt } = saved;
      const home = FARM_IDS.find((f) => DEFAULT_ASSIGNMENTS[f] === position?.good) ?? "gold";
      this.farms = saved.farms ?? { [home]: { position, lastClose, rentLastAt, rentNextAt } };
    } catch {
      /* corrupt save: start fresh */
    }
  }

  save() {
    const { walletUsdc, marketUsdc, farms } = this;
    try {
      this.storage?.setItem(PAPER_STORAGE_KEY, JSON.stringify({ walletUsdc, marketUsdc, farms } satisfies Saved));
    } catch {
      /* storage full or blocked: paper play still works, it just won't survive a reload */
    }
  }

  dispose() {
    this.off();
  }
}

export interface PaperEngineOptions {
  farm?: FarmId;
  purse?: PaperPurse;
  /** The market to trade (default: the farm's own). */
  good?: Good;
  storage?: Storage | null;
  now?: () => number;
  /** Seconds between rent visits (default RENT_VISIT_SEC). */
  rentVisitSec?: number;
  /** Simulated builder fee (default none). */
  builder?: BuilderConfig;
  /** Told about every fill, coin movement, funding payment and ending. */
  onEvent?: (e: LedgerEvent) => void;
}

const initialState = (): EngineState => ({
  mode: "paper",
  ready: false,
  busy: null,
  walletUsdc: PAPER_START_USDC,
  marketUsdc: 0,
  position: null,
  lastClose: null,
  lastFill: null,
  rent: null,
  builderRate: 0,
  error: null,
  trap: null,
});

/** Round money to 1e-6 USDC so float dust never shows up as "0.0000001". */
const usdc = (x: number) => Math.round(x * 1e6) / 1e6;


/** A saved position from before the add-ons loads with the new fields at zero; old field names are carried over. */
const withDefaults = (p: Position): Position => {
  const fees = p.feesPaid ?? 0, funding = p.fundingPaid ?? 0;
  return {
    ...p,
    addedMarginUsdc: p.addedMarginUsdc ?? legacyMargin(p),
    feesPaid: fees,
    fundingPaid: funding,
    slippageUsdc: p.slippageUsdc ?? 0,
    netPnl: netPnl(p.unrealizedPnl ?? 0, fees, funding),
  };
};

export class PaperEngine implements TradingEngine {
  private state: EngineState = initialState();
  private readonly listeners = new Set<(s: EngineState) => void>();
  private readonly marks = new Map<Good, number>();
  private readonly funding = new Map<Good, { rate: number; intervalSec: number; at: number }>();
  private readonly feeRates = new Map<Good, number>();
  private readonly unsubs: (() => void)[] = [];
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private readonly farm: FarmId;
  private readonly purse: PaperPurse;
  private readonly watched = new Set<Good>();
  private readonly now: () => number;
  private readonly visitMs: number;
  private readonly builder: BuilderConfig;
  private readonly tell: (e: LedgerEvent) => void;
  private rentLastAt = 0;
  private rentNextAt = 0;

  constructor(
    private readonly feed: PriceFeed,
    opts: PaperEngineOptions = {},
  ) {
    this.farm = opts.farm ?? "gold";
    this.purse = opts.purse ?? new PaperPurse(opts.storage);
    this.purse.engines.add(this);
    this.now = opts.now ?? Date.now;
    this.visitMs = (opts.rentVisitSec ?? RENT_VISIT_SEC) * 1000;
    this.builder = opts.builder ?? NO_BUILDER;
    this.tell = opts.onEvent ?? (() => {});
    this.state.builderRate = builderFee(1, this.builder);
    this.restore();
    this.assign(this.state.position?.good ?? opts.good ?? DEFAULT_ASSIGNMENTS[this.farm]);
    this.syncHeartbeat();
    if (this.state.position) void this.refreshFunding(this.state.position.good);
  }

  assign(good: Good) {
    this.check(!this.state.position || this.state.position.good === good, "Pack up this farm first, then change its market.");
    this.check(!this.state.trap || this.state.trap.good === good, "Pick up this farm's trap first, then change its market.");
    if (this.watched.has(good)) return;
    this.watched.add(good);
    this.unsubs.push(this.feed.subscribe(good, (t) => this.onTick(t)));
  }

  /** Re-read the save (written by another tab) and keep the live mark. */
  reloadFromPurse() {
    this.restore();
    const p = this.state.position;
    if (p) this.assign(p.good);
    const mark = p ? this.marks.get(p.good) : undefined;
    if (p && mark != null) this.state = { ...this.state, position: this.revalue(p, mark) };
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
    this.tell({ type: "coins", kind: "deposit", usdc: amount, balanceUsdc: this.state.marketUsdc, at: this.now() });
  }

  async takeCoinsHome(amount: number): Promise<void> {
    this.check(amount > 0, "Enter how many coins to take home.");
    this.check(amount <= this.state.marketUsdc + 1e-9, `Only ${fmt(this.state.marketUsdc)} coins are free at the market.`);
    this.set({ walletUsdc: usdc(this.state.walletUsdc + amount), marketUsdc: usdc(this.state.marketUsdc - amount), error: null });
    this.tell({ type: "coins", kind: "withdrawal", usdc: -amount, balanceUsdc: this.state.marketUsdc, at: this.now() });
  }

  async open(params: OpenParams): Promise<void> {
    const { good, side, collateralUsdc } = params;
    this.assign(good);
    this.check(!this.state.position, "A crew is already working a farm. Pack up first.");
    this.check(!this.state.busy, "An order is already being filled. One moment.");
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
    this.check(params.leverage <= maxLeverage, `The ${good} market allows at most ${maxLeverage}x. Choose a smaller stack.`);
    this.check(!this.state.position, "A crew is already working a farm. Pack up first.");

    const leverage = effectiveLeverage(params.leverage, maxLeverage);
    const expected = params.expectedPrice ?? mark!;
    const notional = collateralUsdc * leverage;
    this.set({ busy: "Filling your order", error: null }, false);
    let fill: number, feeRate: number;
    try {
      [fill, feeRate] = await Promise.all([this.fillFor(good, side, notional / expected, expected), this.feeRate(good), this.refreshFunding(good)]).then(
        ([f, r]) => [f, r] as [number, number],
      );
    } finally {
      this.set({ busy: null }, false);
    }
    this.check(!this.state.position, "A crew is already working a farm. Pack up first.");
    this.check(collateralUsdc <= this.state.marketUsdc + 1e-9, `Only ${fmt(this.state.marketUsdc)} coins are free at the market.`);

    this.placeOpen(good, side, collateralUsdc, leverage, fill, expected, this.feesOn(notional, feeRate), usdc(this.state.marketUsdc - collateralUsdc));
  }

  /** The position from a fill: market orders pay the taker fee and slippage; a filled resting order the maker fee and none. */
  private placeOpen(good: Good, side: Side, collateralUsdc: number, leverage: number, fill: number, expected: number, cost: Fees, marketUsdc: number, guards?: Pick<Position, "stopPrice" | "takeProfitPrice">) {
    const size = (collateralUsdc * leverage) / fill, fee = cost.feeUsdc;
    const buy = side === "long";
    const slip = usdc(slippageUsdc(buy, expected, fill, size));
    const at = this.now();
    const base: Position = {
      good,
      side,
      collateralUsdc,
      leverage,
      size,
      entryPrice: fill,
      markPrice: this.marks.get(good) ?? fill,
      liqPrice: 0,
      unrealizedPnl: 0,
      stopPrice: null,
      takeProfitPrice: null,
      openedAt: at,
      addedMarginUsdc: 0,
      feesPaid: fee,
      builderFeesPaid: cost.builderFeeUsdc,
      fundingPaid: 0,
      netPnl: 0,
      slippageUsdc: slip,
    };
    const position = this.revalue({ ...base, ...guards, openLiquidity: cost.liquidity }, base.markPrice);
    const lastFill: FillReceipt = {
      kind: "open",
      good,
      side,
      expectedPrice: expected,
      fillPrice: fill,
      size,
      ...cost,
      slippageUsdc: slip,
      slippageBps: slippageBps(buy, expected, fill),
      isEstimate: false,
      at,
    };
    this.rentLastAt = at;
    this.rentNextAt = at + this.visitMs;
    this.set({ position, marketUsdc, trap: null, lastClose: null, lastFill, rent: this.rentOf(position, null), error: null });
    this.tell({ type: "fill", kind: "open", position, fill: lastFill });
    this.syncHeartbeat();
  }

  // --- traps (expansion spec "Traps"): one at a time, only with no trade open, Paper only for now ---

  async setTrap(t: TrapParams): Promise<void> {
    this.assign(t.good);
    this.check(!this.state.position, "A crew is already working this farm. Pack up first.");
    this.check(!this.state.trap, "A trap is already set here. Pick it up first.");
    this.check(!this.state.busy, "An order is already being filled. One moment.");
    this.check(t.collateralUsdc > 0, "Load some coins on the trader first.");
    this.check(t.collateralUsdc <= this.state.marketUsdc + 1e-9, `Only ${fmt(this.state.marketUsdc)} coins are free at the market. Load more coins first.`);
    const mark = this.marks.get(t.good);
    this.check(mark != null, `No ${t.good} price yet. Wait a second and try again.`);
    this.check(t.price > 0 && !trapHit(t.side, mark!, t.price), "Price is already there. Use Start harvest.");
    let max: number;
    try {
      max = await this.feed.getMaxLeverage(t.good);
    } catch (e) {
      return this.fail((e as Error).message);
    }
    this.check(t.leverage <= max, `The ${t.good} market allows at most ${max}x. Choose a smaller stack.`);
    const leverage = effectiveLeverage(t.leverage, max);
    // The guards are checked against the trap's price, where the trade would start.
    const at = { side: t.side, markPrice: t.price, entryPrice: t.price, liqPrice: liqPrice(t.side, t.price, leverage), stopPrice: null, takeProfitPrice: null } as unknown as Position;
    checkGuards(at, t.stopPrice, t.takeProfitPrice, (c, m) => this.check(c, m));
    this.check(!this.state.trap && !this.state.position, "A trap is already set here. Pick it up first.");
    void this.makerRate(t.good);
    void this.refreshFunding(t.good).catch(() => {});
    this.set({ trap: { ...t, leverage, setAt: this.now() }, marketUsdc: usdc(this.state.marketUsdc - t.collateralUsdc), error: null });
  }

  async pickUpTrap(): Promise<void> {
    const t = this.state.trap;
    if (!t) return;
    this.set({ trap: null, marketUsdc: usdc(this.state.marketUsdc + t.collateralUsdc), error: null });
  }

  /** The price came to the resting order: it fills at its own price, as a maker, with no slippage. */
  private spring(t: Trap) {
    const rate = this.makerRates.get(t.good) ?? PAPER_MAKER_FEE_RATE;
    // Its coins were reserved when it was set: the free coins do not change.
    this.placeOpen(t.good, t.side, t.collateralUsdc, t.leverage, t.price, t.price, this.feesOn(t.collateralUsdc * t.leverage, rate, "maker"), this.state.marketUsdc, { stopPrice: t.stopPrice, takeProfitPrice: t.takeProfitPrice });
  }

  private readonly makerRates = new Map<Good, number>();
  private async makerRate(good: Good): Promise<number> {
    const known = this.makerRates.get(good);
    if (known != null) return known;
    try {
      const r = await this.feed.getMakerFeeRate?.(good);
      if (r != null && r >= 0) {
        this.makerRates.set(good, r);
        return r;
      }
    } catch {
      /* fall back below */
    }
    return PAPER_MAKER_FEE_RATE;
  }

  async setStopLoss(price: number | null): Promise<void> {
    return this.setGuards(price, this.requirePosition().takeProfitPrice);
  }

  async setBell(price: number | null): Promise<void> {
    return this.setGuards(this.requirePosition().stopPrice, price);
  }

  async setGuards(stop: number | null, takeProfit: number | null): Promise<void> {
    const p = this.requirePosition();
    checkGuards(p, stop, takeProfit, (c, m) => this.check(c, m));
    const position = { ...p, stopPrice: stop, takeProfitPrice: takeProfit };
    this.set({ position, error: null });
    this.tell({ type: "guards", position, at: this.now() });
  }

  async addMargin(amount: number): Promise<void> {
    const p = this.requirePosition();
    this.check(!this.state.busy, "An order is still being filled. One moment.");
    this.check(amount > 0, "Pick how many coins to add.");
    this.check(amount <= this.state.marketUsdc + 1e-9, `Only ${fmt(this.state.marketUsdc)} coins are free at the market.`);
    const position = this.revalue({ ...p, addedMarginUsdc: usdc(p.addedMarginUsdc + amount) }, p.markPrice);
    this.set({ position, marketUsdc: usdc(this.state.marketUsdc - amount), rent: this.rentOf(position, this.state.rent?.lastVisit ?? null), error: null });
    this.tell({ type: "coins", kind: "margin", usdc: amount, balanceUsdc: this.state.marketUsdc, at: this.now() });
  }

  async close(expectedPrice?: number): Promise<void> {
    const p = this.requirePosition();
    this.check(!this.state.busy, "An order is still being filled. One moment.");
    const expected = expectedPrice ?? p.markPrice;
    this.set({ busy: "Filling your order", error: null }, false);
    let fill: number;
    try {
      fill = await this.fillFor(p.good, opposite(p.side), p.size, expected);
    } finally {
      this.set({ busy: null }, false);
    }
    const now = this.state.position;
    if (!now) return; // the bell, stop loss or liquidation got there first
    this.settle(now, fill, "manual", expected);
  }

  async addSize(size: number, expectedPrice?: number): Promise<void> {
    const p = this.requirePosition();
    this.check(!this.state.busy, "An order is still being filled. One moment.");
    this.check(size > 0, "Pick how much to add.");
    const expected = expectedPrice ?? p.markPrice;
    const { fill, rate, max } = await this.quote(p.good, p.side, size, expected);
    const now = this.settled(p);
    if (!now) return;
    const cost = this.feesOn(size * fill, rate);
    const next = grown(now, size, fill, cost.feeUsdc, cost.builderFeeUsdc);
    this.check(next.leverage <= max + 1e-9, `That would be ${next.leverage}x. The ${p.good} market allows at most ${max}x.`);
    this.check(!liquidationHit(p.side, now.markPrice, next.liqPrice), "That much would be liquidated at once. Add less, or add margin first.");
    this.applyResize({ ...next, slippageUsdc: usdc(now.slippageUsdc + slippageUsdc(p.side === "long", expected, fill, size)) }, 0, this.receipt("open", p, p.side === "long", expected, fill, size, cost));
  }

  async closePart(share: number, expectedPrice?: number): Promise<void> {
    const p = this.requirePosition();
    this.check(!this.state.busy, "An order is still being filled. One moment.");
    this.check(share > 0 && share < 1, "Pick a share below 100%, or close everything.");
    const expected = expectedPrice ?? p.markPrice;
    const { fill, rate } = await this.quote(p.good, opposite(p.side), p.size * share, expected);
    const now = this.settled(p);
    if (!now) return;
    const size = now.size * share, cost = this.feesOn(size * fill, rate);
    const { position, part } = shrunk(now, share, fill, cost.feeUsdc, this.now(), cost.builderFeeUsdc);
    const slip = slippageUsdc(p.side === "short", expected, fill, size);
    this.applyResize({ ...position, slippageUsdc: usdc(now.slippageUsdc + slip) }, part.backUsdc, this.receipt("close", p, p.side === "short", expected, fill, size, cost));
  }

  /** Exchange and builder fee on a fill. */
  private feesOn(notional: number, rate: number, liquidity: FillReceipt["liquidity"] = "taker"): Fees {
    const exchangeFeeUsdc = usdc(feeOf(notional, rate)), builderFeeUsdc = usdc(builderFee(notional, this.builder));
    return { feeUsdc: usdc(exchangeFeeUsdc + builderFeeUsdc), exchangeFeeUsdc, builderFeeUsdc, liquidity, feeRate: rate };
  }

  private async quote(good: Good, side: Side, size: number, expected: number) {
    this.set({ busy: "Filling your order", error: null }, false);
    try {
      const [fill, rate, max] = await Promise.all([this.fillFor(good, side, size, expected), this.feeRate(good), this.feed.getMaxLeverage(good)]);
      return { fill, rate, max };
    } catch (e) {
      return this.fail((e as Error).message);
    } finally {
      this.set({ busy: null }, false);
    }
  }

  /** The position as it is after waiting for a quote, with funding charged up to now at its old size. null if it closed meanwhile. */
  private settled(was: Position): Position | null {
    const p = this.state.position;
    if (!p || p.openedAt !== was.openedAt || p.good !== was.good) return null;
    return { ...p, fundingPaid: p.fundingPaid + this.accrued(p, this.now()) };
  }

  private receipt(kind: FillReceipt["kind"], p: Position, buy: boolean, expected: number, fill: number, size: number, cost: Fees): FillReceipt {
    return {
      kind,
      good: p.good,
      side: p.side,
      expectedPrice: expected,
      fillPrice: fill,
      size,
      ...cost,
      slippageUsdc: usdc(slippageUsdc(buy, expected, fill, size)),
      slippageBps: slippageBps(buy, expected, fill),
      isEstimate: false,
      at: this.now(),
    };
  }

  private applyResize(next: Position, back: number, lastFill: FillReceipt) {
    const at = this.now(), was = this.state.position;
    this.rentLastAt = at;
    const position = this.revalue(next, next.markPrice);
    this.set({ position, lastFill, marketUsdc: usdc(this.state.marketUsdc + back), rent: this.rentOf(position, this.state.rent?.lastVisit ?? null), error: null });
    const funding = position.fundingPaid + sumParts(position.partsClosed).funding - (was ? was.fundingPaid + sumParts(was.partsClosed).funding : 0);
    if (funding) this.tell({ type: "funding", good: position.good, usdc: funding, at });
    this.tell({ type: "fill", kind: lastFill.kind === "open" ? "increase" : "partClose", position, fill: lastFill });
  }

  /** Paper only: restore 1,000 coins and clear everything. */
  reset() {
    this.state = { ...initialState(), ready: this.state.ready, builderRate: this.state.builderRate };
    this.syncHeartbeat();
    this.set({ walletUsdc: PAPER_START_USDC, marketUsdc: 0 });
  }

  dispose() {
    this.purse.engines.delete(this);
    if (!this.purse.engines.size) this.purse.dispose();
    for (const off of this.unsubs.splice(0)) off();
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    this.listeners.clear();
  }

  // --- internals ---

  /** Mark, PnL after costs and the liquidation line from the current margin. */
  private revalue(p: Position, mark: number): Position {
    const unrealized = pnl(p.side, p.size, p.entryPrice, mark);
    const margin = marginOf(p.collateralUsdc, p.addedMarginUsdc, p.feesPaid, p.fundingPaid);
    return {
      ...p,
      markPrice: mark,
      unrealizedPnl: unrealized,
      netPnl: netPnl(unrealized, p.feesPaid, p.fundingPaid),
      liqPrice: liqFromMargin(p.side, p.entryPrice, p.size, margin),
    };
  }

  private rentOf(p: Position, lastVisit: RentState["lastVisit"]): RentState {
    const f = this.funding.get(p.good);
    return {
      perHourUsdc: f ? rentPerHour(p.side, p.size * p.entryPrice, f.rate, f.intervalSec) : 0,
      nextVisitAt: this.rentNextAt,
      lastVisit,
      isEstimate: false,
    };
  }

  /** Funding accrued since the collector's last visit. */
  private accrued(p: Position, at: number) {
    const f = this.funding.get(p.good);
    if (!f) return 0;
    return fundingOf(p.side, p.size * p.entryPrice, f.rate, (at - this.rentLastAt) / 1000, f.intervalSec);
  }

  /** The collector's visit: everything since the last one in one go (also after a sleep). */
  private rentVisit() {
    const p = this.state.position;
    const at = this.now();
    if (!p || at < this.rentNextAt) return;
    const amount = this.accrued(p, at);
    this.rentLastAt = at;
    this.rentNextAt = at + this.visitMs;
    const position = this.revalue({ ...p, fundingPaid: p.fundingPaid + amount }, p.markPrice);
    this.set({ position, rent: this.rentOf(position, { amountUsdc: amount, at }) });
    if (amount) this.tell({ type: "funding", good: p.good, usdc: amount, at });
    void this.refreshFunding(p.good);
    if (liquidationHit(position.side, position.markPrice, position.liqPrice)) this.settle(position, position.liqPrice, "liquidated", position.liqPrice);
  }

  private async fillFor(good: Good, side: Side, size: number, expected: number): Promise<number> {
    try {
      const f = await this.feed.estimateFill?.(good, side, size);
      return f != null && f > 0 ? f : expected;
    } catch {
      return expected; // book unreadable: fill at mark, no slippage
    }
  }

  private async feeRate(good: Good): Promise<number> {
    const known = this.feeRates.get(good);
    if (known != null) return known;
    try {
      const r = await this.feed.getTakerFeeRate?.(good);
      if (r != null && r >= 0) {
        this.feeRates.set(good, r);
        return r;
      }
    } catch {
      /* fall back below */
    }
    return PAPER_TAKER_FEE; // Phoenix rate unreadable: the constant 5 bps
  }

  private async refreshFunding(good: Good) {
    const known = this.funding.get(good);
    if (known && this.now() - known.at < FUNDING_REFRESH_MS) return;
    try {
      const f = await this.feed.getFunding?.(good);
      if (f && Number.isFinite(f.rate) && f.intervalSec > 0) {
        this.funding.set(good, { ...f, at: this.now() });
        const p = this.state.position;
        if (p && p.good === good) this.set({ rent: this.rentOf(p, this.state.rent?.lastVisit ?? null) }, false);
      }
    } catch {
      /* keep the last rate (or none: rent 0) */
    }
  }

  private onTick(t: PriceTick) {
    this.marks.set(t.good, t.mark);
    const trap = this.state.trap;
    if (trap && trap.good === t.good && !this.state.position && trapHit(trap.side, t.mark, trap.price)) return this.spring(trap);
    const p = this.state.position;
    if (!p || p.good !== t.good) {
      if (!this.state.ready) this.set({ ready: true }, false);
      return;
    }
    const mark = t.mark;
    const updated = this.revalue(p, mark);
    if (bellHit(p.side, mark, p.takeProfitPrice)) return this.settle(updated, p.takeProfitPrice!, "bell", p.takeProfitPrice!);
    if (stopHit(p.side, mark, p.stopPrice)) return this.settle(updated, p.stopPrice!, "stopLoss", p.stopPrice!);
    if (liquidationHit(p.side, mark, updated.liqPrice)) return this.settle(updated, updated.liqPrice, "liquidated", updated.liqPrice);
    this.set({ position: updated, ready: true }, false); // ticks are not saved: the mark is live data
  }

  private settle(p: Position, exitPrice: number, reason: CloseReason, expected: number) {
    const at = this.now();
    const last = this.accrued(p, at), funding = usdc(p.fundingPaid + last); // the collector's last visit
    const stake = p.collateralUsdc + p.addedMarginUsdc;
    const buy = p.side === "short"; // closing a short buys
    const cost = this.feesOn(reason === "liquidated" ? 0 : p.size * exitPrice, this.feeRates.get(p.good) ?? PAPER_TAKER_FEE), closeFee = cost.feeUsdc;
    const closeSlip = reason === "manual" ? usdc(slippageUsdc(buy, expected, exitPrice, p.size)) : 0;
    const fees = usdc(p.feesPaid + closeFee);
    // Liquidation: everything put in is lost. The price result is what makes the net equal −stake.
    const realizedPnl = reason === "liquidated" ? usdc(-stake + fees + funding) : usdc(pnl(p.side, p.size, p.entryPrice, exitPrice));
    const back = reason === "liquidated" ? 0 : Math.max(0, usdc(stake + realizedPnl - fees - funding));
    const lastFill: FillReceipt | null =
      reason === "liquidated"
        ? this.state.lastFill
        : {
            kind: "close",
            good: p.good,
            side: p.side,
            expectedPrice: expected,
            fillPrice: exitPrice,
            size: p.size,
            ...cost,
            slippageUsdc: closeSlip,
            slippageBps: reason === "manual" ? slippageBps(buy, expected, exitPrice) : 0,
            isEstimate: false,
            at,
          };
    const early = sumParts(p.partsClosed);
    const close: LastClose = {
      reason,
      realizedPnl: usdc(realizedPnl + early.pnl),
      at,
      feesPaid: usdc(fees + early.fees),
      builderFeesPaid: usdc((p.builderFeesPaid ?? 0) + cost.builderFeeUsdc + early.builder),
      fundingPaid: usdc(funding + early.funding),
      slippageUsdc: usdc(p.slippageUsdc + closeSlip),
      stakeUsdc: usdc(stake + early.stake),
      partsClosed: p.partsClosed,
    };
    this.set({ position: null, rent: null, lastFill, marketUsdc: usdc(this.state.marketUsdc + back), lastClose: close, error: null });
    if (last) this.tell({ type: "funding", good: p.good, usdc: last, at });
    this.tell({ type: "closed", position: p, exitPrice, close, fill: reason === "liquidated" ? null : lastFill, balanceUsdc: this.state.marketUsdc });
    this.syncHeartbeat();
  }

  private requirePosition(): Position {
    const p = this.state.position;
    this.check(p != null, "No farm is running. Start a harvest first.");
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

  /** Spec: state is emitted at least once per second while a position is open. The rent collector checks his clock too. */
  private syncHeartbeat() {
    if (this.state.position && !this.heartbeat) {
      this.heartbeat = setInterval(() => {
        if (this.state.position && this.now() >= this.rentNextAt) this.rentVisit();
        else this.emit();
      }, HEARTBEAT_MS);
    } else if (!this.state.position && this.heartbeat) {
      clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
  }

  private set(patch: Partial<EngineState>, save = true) {
    const before = this.state;
    this.state = { ...before, ...patch };
    if (save) this.persist();
    this.emit();
    if (this.state.walletUsdc === before.walletUsdc && this.state.marketUsdc === before.marketUsdc) return;
    for (const x of this.purse.engines) if (x !== this) x.readPurse();
  }

  /** Another farm moved coins. */
  private readPurse() {
    this.state = { ...this.state, walletUsdc: this.purse.walletUsdc, marketUsdc: this.purse.marketUsdc };
    this.emit();
  }

  private emit() {
    for (const l of this.listeners) l(this.state);
  }

  private persist() {
    const { walletUsdc, marketUsdc, position, lastClose, trap } = this.state;
    Object.assign(this.purse, { walletUsdc, marketUsdc });
    this.purse.farms[this.farm] = { position, trap: trap ?? null, lastClose, rentLastAt: this.rentLastAt, rentNextAt: this.rentNextAt };
    this.purse.save();
  }

  private restore() {
    const { walletUsdc, marketUsdc } = this.purse, saved = this.purse.farms[this.farm];
    this.state = { ...this.state, walletUsdc, marketUsdc };
    if (!saved) return;
    try {
      const position = saved.position ? withDefaults(saved.position) : null;
      const at = this.now();
      this.rentLastAt = saved.rentLastAt ?? position?.openedAt ?? at;
      this.rentNextAt = saved.rentNextAt ?? this.rentLastAt + this.visitMs;
      const lc = saved.lastClose;
      this.state = {
        ...this.state,
        position,
        trap: saved.trap ?? null,
        rent: position ? this.rentOf(position, null) : null,
        lastClose: lc ? { feesPaid: 0, builderFeesPaid: 0, fundingPaid: 0, slippageUsdc: 0, stakeUsdc: 0, ...(lc as Partial<NonNullable<EngineState["lastClose"]>>), reason: closeReason(lc.reason), realizedPnl: lc.realizedPnl, at: lc.at } : null,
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
