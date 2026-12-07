// Live engine (SPEC.md "Live engine"): real orders on Phoenix perps, signed by the player's wallet.
// Built from the step 3 and step 12 spikes on /spike. Every action is one wallet approval:
//   loadCoins     first time: register (Phoenix submits it), then deposit. After that: deposit.
//   open          moves the coins into the farm's own isolated account (made the first time), then a market order.
//   setStopLoss  cancel the old trigger pair and place the new one (stop loss and take profit share one).
//   setBell       same transaction shape as setStopLoss.
//   close         cancel the trigger pair and send a reduce-only market order.
//   addSize     market order on the same side. closePart: reduce-only market order for a share. The triggers cover 100% of whatever is open.
//   addMargin   moves coins into the farm's isolated account, from the market and then from the wallet.
// One engine holds one farm's trade (SPEC-UPDATE-1.md). A trade opened before that sits on the shared account (subaccount 0):
// the farm whose market it is keeps it until it is closed.
// Costs (SPEC-ADDONS.md): the fee is read from Phoenix's fills (estimated from the taker rate until they show up),
// slippage come from the fill price against the mark the player saw, and rent is estimated from the hourly funding rate.
// State comes from the Phoenix trader snapshot (polled) plus the live mark from the price feed.

import { phoenixFetch } from "@/lib/phoenixFetch";
import type { WalletSource } from "@/wallet/types";
import { legacyMargin } from "./legacy";
import {
  AccountRole,
  address,
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE,
  appendTransactionMessageInstructions,
  compileTransaction,
  createSolanaRpc,
  createTransactionMessage,
  getTransactionEncoder,
  isSolanaError,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type Instruction,
  type Signature,
} from "@solana/kit";
import {
  buildCancelConditionalOrderIx,
  buildSetComputeUnitLimitIx,
  buildTakeProfitStopLossTriggerOrders,
  createPhoenixClient,
  decodeConditionalOrderCollection,
  flight,
  MarginType,
  OrderFlags,
  priceUsdToTicksWithMarketParams,
  Side as PhoenixSide,
  symbol as phoenixSymbol,
  type Authority,
  type MarketAddress,
  type PhoenixClient,
  type RegisterIxInstruction,
  type TraderAddress,
} from "@ellipsis-labs/rise";
import {
  FARM_ACCOUNT,
  SHARED_ACCOUNT,
  closeFromFills,
  friendlyError,
  inferCloseReason,
  lotsToUnits,
  sizeInLots,
  toPosition,
  uiNumber,
  openingFill,
  resizeFill,
  type FillInput,
  liquidityOf,
  type LiveOpenRecord,
  type MarketParams,
} from "./phoenixMapping";
import { MAX_BUILDER_BPS, NO_BUILDER, builderPartOf, sendRouted, type BuilderConfig } from "./builder";
import { checkGuards } from "./guards";
import { grown, shrunk, sumParts } from "./resize";
import { PAPER_TAKER_FEE, RENT_VISIT_SEC, feeOf, roomFor, fundingOf, netPnl, pnl, rentPerHour, slippageBps, slippageUsdc } from "./math";
import { DEFAULT_ASSIGNMENTS, type CloseReason, type EngineState, type FarmId, type FillReceipt, type Good, type OpenParams, type Position, type PriceFeed, type RentState, type TradingEngine } from "./types";

export interface PhoenixEngineOptions {
  farm?: FarmId;
  account?: PhoenixAccount;
  /** The market to trade (default: the farm's own). */
  good?: Good;
  apiUrl?: string;
  rpcUrl: string;
  storage?: Storage | null;
  now?: () => number;
  /** The builder route for orders (default none: plain orders). */
  builder?: BuilderConfig;
}

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const RECORD_KEY = "bazaar.live.v1";
const POLL_OPEN_MS = 3_000;
const POLL_IDLE_MS = 15_000;
/** Farms that read within this time of each other share one read. */
const SHARE_MS = 2_000;
const CONFIRM_TIMEOUT_MS = 60_000;
/** Solana's maximum. A routed order uses about 190,000 units, and a busy book can take more than 600,000; the default limit is 200,000. */
const ORDER_COMPUTE_UNITS = 1_400_000;

const ACCOUNT = FARM_ACCOUNT, SHARED = SHARED_ACCOUNT;

type Rpc = ReturnType<typeof createSolanaRpc>;
type Snapshot = Awaited<ReturnType<ReturnType<PhoenixClient["api"]["traders"]>["getTraderStateSnapshot"]>>["snapshot"];
type Subaccount = Snapshot["subaccounts"][number];
type PositionRow = Subaccount["positions"][number];

/** One wallet's accounts on Phoenix: read once and shared by the farms' engines. */
export class PhoenixAccount {
  readonly engines = new Set<PhoenixEngine>();
  /** One order at a time, whichever farm it is for. */
  busy = false;
  private last: { at: number; read: Promise<readonly [Snapshot, number]> } | null = null;

  read(maxAgeMs: number, load: () => Promise<readonly [Snapshot, number]>) {
    const now = Date.now();
    if (!this.last || now - this.last.at > maxAgeMs) {
      const read = load(), mine = { at: now, read };
      this.last = mine;
      read.catch(() => this.last === mine && (this.last = null));
    }
    return this.last.read;
  }
}

export class PhoenixEngine implements TradingEngine {
  private state: EngineState = {
    mode: "live",
    ready: false,
    busy: null,
    walletUsdc: 0,
    marketUsdc: 0,
    position: null,
    lastClose: null,
    lastFill: null,
    rent: null,
    builderRate: 0,
    error: null,
  };
  private readonly listeners = new Set<(s: EngineState) => void>();
  private readonly unsubs: (() => void)[] = [];
  private readonly marks = new Map<Good, number>();
  private readonly markets = new Map<Good, Promise<MarketParams>>();
  private readonly client: PhoenixClient;
  private readonly rpc: Rpc;
  private readonly apiUrl: string;
  private readonly storage: Storage | null;
  private readonly now: () => number;
  private readonly authority: Authority;
  private readonly account: PhoenixAccount;
  private readonly farm: FarmId;
  private good: Good;
  /** The account the open trade is on: the farm's own, or the shared one for a trade from before. */
  private sub: number;
  private subaccounts: readonly Subaccount[] = [];
  private registered: boolean | null = null; // null until the first snapshot
  private accountCollateral = 0;
  private poll: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  /** Set while this engine closes the position itself, so the vanish is read as "manual". */
  private closing: { collateralBefore: number; expected: number } | null = null;
  private readonly funding = new Map<Good, { rate: number; intervalSec: number; at: number }>();
  private lastVisit: RentState["lastVisit"] = null;
  /** The registered builder, once Phoenix's records confirm it. Orders are routed only after its rate is in the state, so it is shown first. */
  private route: { traderKey: TraderAddress; rate: number } | null = null;
  /** Builder rate on the order being sent (0: sent plain). */
  private charged = 0;
  /** Signature of the order being sent, once the network has it. */
  private sent: string | null = null;

  constructor(
    private readonly feed: PriceFeed,
    private readonly wallet: Pick<WalletSource, "address" | "oneTap" | "signTransaction">,
    opts: PhoenixEngineOptions,
  ) {
    this.apiUrl = opts.apiUrl ?? "https://perp-api.phoenix.trade";
    this.client = createPhoenixClient({ apiUrl: this.apiUrl, rpcUrl: opts.rpcUrl });
    this.rpc = createSolanaRpc(opts.rpcUrl);
    this.storage = opts.storage === undefined ? defaultStorage() : opts.storage;
    this.now = opts.now ?? Date.now;
    this.authority = address(wallet.address) as Authority;
    this.account = opts.account ?? new PhoenixAccount();
    this.account.engines.add(this);
    this.farm = opts.farm ?? "gold";
    this.sub = ACCOUNT[this.farm];
    this.good = opts.good ?? DEFAULT_ASSIGNMENTS[this.farm];
    this.watch(this.good);
    void this.refresh();
    void this.loadRoute(opts.builder ?? NO_BUILDER);
  }

  /** True once the first snapshot shows this wallet has no Phoenix trading account yet. */
  get needsSetup(): boolean {
    return this.registered === false;
  }

  // --- TradingEngine ---

  assign(good: Good): void {
    const p = this.state.position;
    this.check(!p || p.good === good, "Pack up this farm first, then change its market.");
    this.good = good;
    this.watch(good);
    void this.refresh(POLL_IDLE_MS); // it may hold a trade on that market already
  }

  private watch(good: Good) {
    if (this.marks.has(good)) return;
    this.marks.set(good, NaN); // watched, no price yet
    this.unsubs.push(
      this.feed.subscribe(good, (t) => {
        this.marks.set(good, t.mark);
        this.onMark(good, t.mark);
      }),
    );
  }

  private mark(good: Good): number | undefined {
    const m = this.marks.get(good);
    return m && m > 0 ? m : undefined;
  }

  /** Coins left on a farm's account after Phoenix closed its trade go back to the shared account. */
  private sweepIxs() {
    return Promise.all(this.idle().map((s) => this.client.ixs.buildTransferCollateralChildToParent({ authority: this.authority, traderPdaIndex: 0, childSubaccountIndex: s.subaccountIndex })));
  }

  private idle() {
    const ours = Object.values(ACCOUNT);
    return this.subaccounts.filter((s) => ours.includes(s.subaccountIndex) && Number(s.collateral) > 0 && !s.positions.some((r) => Number(r.basePositionLots) !== 0));
  }

  getState(): EngineState {
    return this.state;
  }

  subscribe(listener: (s: EngineState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  async loadCoins(usdc: number): Promise<void> {
    return this.action("Loading coins", async () => {
      this.check(usdc > 0, "Pick an amount of coins above zero.");
      this.check(usdc <= this.state.walletUsdc + 1e-9, `You only have ${fmt(this.state.walletUsdc)} USDC at home.`);
      if (this.registered === false) {
        // First-time setup: Phoenix creates the trading account. Separate approval, Phoenix submits it.
        this.set({ busy: this.wallet.oneTap ? "First-time setup: opening your trading account" : "First-time setup: approve 1 of 2 in your wallet" });
        const built = await this.client.api
          .exchange()
          .buildRegisterIxs({ traderAuthority: this.authority, txFeePayer: this.authority, maxPositions: 32 });
        const wire = await this.sign(built.instructions.map(registerToKit));
        this.set({ busy: "Setting up your Phoenix account…" });
        const sent = await this.client.api.exchange().sendRegisterIxs({
          transaction: wire,
          traderAuthority: this.authority,
          txFeePayer: this.authority,
          maxPositions: built.maxPositions,
          traderPdaIndex: 0,
          traderSubaccountIndex: 0,
        });
        await this.confirm(sent.signature);
        this.registered = true;
        this.set({ busy: this.wallet.oneTap ? "Moving the coins to market" : "Approve 2 of 2: move the coins to market" });
      }
      const { instructions } = await this.client.ixs.buildDepositIxs({ authority: this.authority, amount: toMicro(usdc) });
      await this.send(instructions);
    });
  }

  async takeCoinsHome(usdc: number): Promise<void> {
    return this.action("Taking coins home", async () => {
      this.check(usdc > 0, "Pick an amount of coins above zero.");
      this.check(usdc <= this.state.marketUsdc + 1e-9, `Only ${fmt(this.state.marketUsdc)} USDC can come home right now.`);
      const { instructions } = await this.client.ixs.buildWithdrawIxs({ authority: this.authority, amount: toMicro(usdc, "floor") });
      await this.send([...(await this.sweepIxs()), ...instructions]);
    });
  }

  async open(params: OpenParams): Promise<void> {
    return this.action("Sending the trader", async () => {
      const { good, side, collateralUsdc, leverage } = params;
      this.good = good;
      this.watch(good);
      void this.refreshFunding(good);
      this.check(!this.state.position, "A crew is already working a farm. Pack up first.");
      this.check(collateralUsdc > 0, "Load some coins first.");
      this.check(collateralUsdc <= this.state.marketUsdc + 1e-9, `Only ${fmt(this.state.marketUsdc)} USDC is at the market. Load more coins first.`);
      const max = await this.feed.getMaxLeverage(good);
      this.check(leverage >= 1 && leverage <= max, `This market allows at most ${max}x.`);
      const mark = this.mark(good);
      this.check(mark != null, "Waiting for a live price. Try again in a moment.");
      const m = await this.market(good);
      const want = (collateralUsdc * leverage) / mark!;
      const [rate, fill] = await Promise.all([this.feed.getTakerFeeRate?.(good).catch(() => null), this.feed.estimateFill?.(good, side, want).catch(() => null)]);
      const slip = fill ? slippageBps(side === "long", mark!, fill) / 10_000 : 0.002;
      const lots = sizeInLots(roomFor(collateralUsdc, leverage, max, (rate ?? PAPER_TAKER_FEE) + (this.route?.rate ?? 0), slip), 1, mark!, m);
      this.check(lots >= 1, `That is below Phoenix's smallest ${good} order (${lotsToUnits(1, m)} ${good}). Load more coins or send a bigger crew.`);
      const at0 = { authority: this.authority, traderPdaIndex: 0, traderSubaccountIndex: ACCOUNT[this.farm] };
      this.sub = ACCOUNT[this.farm];
      const orderPacket = await this.client.orderPackets.buildMarketOrderPacket({
        symbol: good,
        side: side === "long" ? PhoenixSide.Bid : PhoenixSide.Ask,
        baseUnits: units(lots, m),
      });
      const ixs: Instruction[] = [
        ...(await this.sweepIxs()),
        ...(this.subaccounts.some((s) => s.subaccountIndex === this.sub) ? [] : [await this.client.ixs.buildRegisterTrader({ ...at0, marginType: MarginType.Isolated })]),
        await this.client.ixs.buildSyncParentToChild({ traderWallet: this.authority, traderPdaIndex: 0, traderSubaccountIndex: this.sub }),
        await this.client.ixs.buildTransferCollateral({ authority: this.authority, traderPdaIndex: 0, srcSubaccountIndex: SHARED, dstSubaccountIndex: this.sub, amount: toMicro(collateralUsdc, "floor") }),
        await this.client.ixs.buildPlaceMarketOrder({ ...at0, symbol: phoenixSymbol(good), orderPacket }),
      ];
      const at = this.now();
      const expected = params.expectedPrice ?? mark!;
      this.lastVisit = null;
      this.saveRecord({ good, side, collateralUsdc, leverage, openedAt: at, expectedPrice: expected, rentLastAt: at, rentNextAt: at + RENT_VISIT_SEC * 1000 });
      try {
        await this.sendOrder(ixs, false);
      } catch (e) {
        this.saveRecord(null);
        throw e;
      }
      const tradeId = this.sent ?? undefined, record = this.loadRecord();
      if (record) this.saveRecord({ ...record, tradeId });
      this.check(this.state.position != null, "The order did not fill. Nothing was traded; try again.");
      await this.openReceipt(expected, tradeId);
    });
  }

  async setStopLoss(price: number | null): Promise<void> {
    return this.setGuards(price, this.state.position?.takeProfitPrice ?? null);
  }

  async setBell(price: number | null): Promise<void> {
    return this.setGuards(this.state.position?.stopPrice ?? null, price);
  }

  async setGuards(stop: number | null, takeProfit: number | null): Promise<void> {
    return this.action(stop != null && takeProfit != null ? "Setting the stop loss and take profit" : stop != null ? "Setting the stop loss" : takeProfit != null ? "Setting the take profit" : "Removing the guards", async () => {
      const p = this.requirePosition();
      checkGuards(p, stop, takeProfit, (c, m) => this.check(c, m));
      await this.replaceTriggers(stop, takeProfit);
    });
  }

  async close(expectedPrice?: number): Promise<void> {
    return this.action("Packing up", async () => {
      const p = this.requirePosition();
      const expected = expectedPrice ?? p.markPrice;
      const m = await this.market(p.good);
      const lots = Math.round(p.size * 10 ** m.baseLotsDecimals);
      const orderPacket = await this.client.orderPackets.buildMarketOrderPacket({
        symbol: p.good,
        side: p.side === "long" ? PhoenixSide.Ask : PhoenixSide.Bid,
        baseUnits: units(lots, m),
        orderFlags: OrderFlags.ReduceOnly,
      });
      const ixs: Instruction[] = [
        ...(await this.cancelTriggerIxs(p.good)), // no stray stop loss or take profit left behind
        await this.client.ixs.buildPlaceMarketOrder({ ...this.who(), symbol: phoenixSymbol(p.good), orderPacket }),
        ...(this.sub === SHARED ? [] : [await this.client.ixs.buildTransferCollateralChildToParent({ authority: this.authority, traderPdaIndex: 0, childSubaccountIndex: this.sub })]),
      ];
      this.closing = { collateralBefore: this.accountCollateral, expected };
      try {
        await this.sendOrder(ixs, true);
      } finally {
        this.closing = null;
      }
    });
  }

  /** Added margin, one approval. On the shared account coins at market already back the trade, so only a deposit from home adds protection. */
  async addMargin(usdc: number): Promise<void> {
    return this.action("Adding margin", async () => {
      this.requirePosition();
      this.check(usdc > 0, "Pick how many coins to add.");
      const shared = this.sub === SHARED, fromHome = shared ? usdc : Math.max(0, usdc - this.state.marketUsdc);
      this.check(fromHome <= this.state.walletUsdc + 1e-9, `You only have ${fmt(this.state.walletUsdc + (shared ? 0 : this.state.marketUsdc))} USDC to add.`);
      const ixs: Instruction[] = shared ? [] : await this.sweepIxs();
      if (fromHome > 0) ixs.push(...(await this.client.ixs.buildDepositIxs({ authority: this.authority, amount: toMicro(fromHome) })).instructions);
      if (!shared) ixs.push(await this.client.ixs.buildTransferCollateral({ authority: this.authority, traderPdaIndex: 0, srcSubaccountIndex: SHARED, dstSubaccountIndex: this.sub, amount: toMicro(usdc, "floor") }));
      await this.send(ixs);
      const r = this.loadRecord();
      if (r) this.saveRecord({ ...r, addedMarginUsdc: (r.addedMarginUsdc ?? 0) + usdc });
      await this.refresh();
    });
  }

  async addSize(size: number, expectedPrice?: number): Promise<void> {
    return this.action("Adding to the position", async () => {
      const p = this.requirePosition(), m = await this.market(p.good);
      const lots = Math.floor(size * 10 ** m.baseLotsDecimals + 1e-9), expected = expectedPrice ?? p.markPrice;
      this.check(lots >= 1, `That is below Phoenix's smallest order (${lotsToUnits(1, m)} ${p.good}).`);
      const max = await this.feed.getMaxLeverage(p.good), next = grown(p, lotsToUnits(lots, m), expected, 0);
      this.check(next.leverage <= max + 1e-9, `That would be ${next.leverage}x. This market allows at most ${max}x.`);
      await this.resize(p, m, lots, true, expected);
    });
  }

  async closePart(share: number, expectedPrice?: number): Promise<void> {
    return this.action("Closing part of the position", async () => {
      const p = this.requirePosition(), m = await this.market(p.good);
      this.check(share > 0 && share < 1, "Pick a share below 100%, or close everything.");
      const all = Math.round(p.size * 10 ** m.baseLotsDecimals), lots = Math.round(all * share);
      this.check(lots >= 1 && all - lots >= 1, `This position is too small to split. Phoenix's smallest order is ${lotsToUnits(1, m)} ${p.good}.`);
      await this.resize(p, m, lots, false, expectedPrice ?? p.markPrice);
    });
  }

  /** Send the market order, then record what actually filled (it can be less than asked). */
  private async resize(p: Position, m: MarketParams, lots: number, add: boolean, expected: number) {
    const buy = (p.side === "long") === add;
    const orderPacket = await this.client.orderPackets.buildMarketOrderPacket({
      symbol: p.good,
      side: buy ? PhoenixSide.Bid : PhoenixSide.Ask,
      baseUnits: units(lots, m),
      ...(add ? {} : { orderFlags: OrderFlags.ReduceOnly }),
    });
    await this.sendOrder([await this.client.ixs.buildPlaceMarketOrder({ ...this.who(), symbol: phoenixSymbol(p.good), orderPacket })], !add);
    const signature = this.sent;
    const cur = this.state.position;
    if (!cur) return; // a stop loss, take profit or liquidation closed it meanwhile
    const toLots = (x: number) => Math.round(x * 10 ** m.baseLotsDecimals);
    const before = toLots(p.size), after = toLots(cur.size);
    this.check(add ? after > before : after < before, "The order did not fill. Nothing was traded; try again.");
    const size = lotsToUnits(Math.abs(after - before), m);

    let row: FillInput | null = null;
    for (let attempt = 0; attempt < 3 && !row && !this.disposed; attempt++) {
      try {
        row = resizeFill(await this.fills(p.good, 10), p.good, lotsToUnits(before, m), lotsToUnits(after, m));
      } catch {
        /* retry */
      }
      if (!row) await sleep(1_500);
    }
    const fill = row ? Number(row.price) : add ? (cur.size * cur.entryPrice - p.size * p.entryPrice) / size : expected;
    const exchange = usdc6(row ? Number(row.fees) : feeOf(size * fill, (await this.feed.getTakerFeeRate?.(p.good).catch(() => null)) ?? PAPER_TAKER_FEE));
    const builder = usdc6(size * fill * this.charged), fee = usdc6(exchange + builder);
    const slip = usdc6(slippageUsdc(buy, expected, fill, size)), at = this.now();

    const r = this.loadRecord();
    const held = { ...p, feesPaid: r?.feesPaid ?? p.feesPaid, builderFeesPaid: r?.builderFeesPaid ?? p.builderFeesPaid, fundingPaid: usdc6((r?.fundingPaid ?? p.fundingPaid) + this.accrued(p, r, at)) };
    const next = add ? grown(held, size, fill, fee, builder) : shrunk(held, size / p.size, fill, fee, at, builder).position;
    this.saveRecord({
      ...(r ?? { good: p.good, side: p.side, openedAt: p.openedAt }),
      collateralUsdc: next.collateralUsdc,
      leverage: next.leverage,
      addedMarginUsdc: next.addedMarginUsdc,
      feesPaid: next.feesPaid,
      builderFeesPaid: next.builderFeesPaid,
      fundingPaid: next.fundingPaid,
      slippageUsdc: usdc6(p.slippageUsdc + slip),
      partsClosed: next.partsClosed,
      rentLastAt: at,
      rentNextAt: r?.rentNextAt ?? at + RENT_VISIT_SEC * 1000,
    });
    this.set({
      lastFill: { kind: add ? "open" : "close", good: p.good, side: p.side, expectedPrice: expected, fillPrice: fill, size, feeUsdc: fee, exchangeFeeUsdc: exchange, builderFeeUsdc: builder, slippageUsdc: slip, slippageBps: slippageBps(buy, expected, fill), isEstimate: !row, ...liquidityOf(row, exchange, size * fill, PAPER_TAKER_FEE), at, sent: signature && p.tradeId ? { signature, tradeId: p.tradeId, kind: add ? "increase" : "partClose" } : undefined },
    });
    await this.refresh();
  }

  private who = () => ({ authority: this.authority, traderPdaIndex: 0, traderSubaccountIndex: this.sub });

  /** Newest fills on this trade's account. Another account of the wallet may trade the same market. */
  private async fills(good: Good, limit: number): Promise<FillInput[]> {
    const sub = this.sub, res = await this.client.api.trades().getTraderTradesHistory(this.authority, { pdaIndex: 0, marketSymbol: good, limit: limit * 3 });
    return (res.data as unknown as FillInput[]).filter((f) => (f.subaccountIndex ?? SHARED) === sub).slice(0, limit);
  }

  dispose(): void {
    this.disposed = true;
    this.account.engines.delete(this);
    for (const off of this.unsubs.splice(0)) off();
    if (this.poll) clearTimeout(this.poll);
    this.listeners.clear();
  }

  // --- trader state ---

  /** Re-read Phoenix and the wallet, then derive the game state. Detects endings we did not cause. */
  private async refresh(maxAgeMs = SHARE_MS): Promise<void> {
    // One at a time: two reads that both find the trade gone would report its end twice.
    if (this.reading && maxAgeMs > 0) return this.reading;
    while (this.reading) await this.reading;
    this.reading = this.readNow(maxAgeMs).finally(() => (this.reading = null));
    await this.reading;
  }
  private reading: Promise<void> | null = null;

  private async readNow(maxAgeMs: number): Promise<void> {
    if (this.poll) clearTimeout(this.poll);
    try {
      const [snap, walletUsdc] = await this.account.read(maxAgeMs, () =>
        Promise.all([this.client.api.traders().getTraderStateSnapshot(this.authority, { traderPdaIndex: 0 }).then((r) => r.snapshot), this.walletUsdcBalance()] as const),
      );
      if (this.disposed) return;
      this.subaccounts = snap.subaccounts ?? [];
      const at = (i: number) => this.subaccounts.find((s) => s.subaccountIndex === i), cross = at(SHARED), own = at(ACCOUNT[this.farm]);
      const openOn = (s: Subaccount | undefined, good?: Good): PositionRow | undefined => s?.positions?.find((r) => Number(r.basePositionLots) !== 0 && (!good || r.symbol === good));
      this.registered = cross != null;
      const before = this.state.position, coins = (s: Subaccount | undefined) => Number(s?.collateral ?? 0) / 1e6;
      const collateral = coins(cross) + coins(own); // closing moves coins from one to the other
      const free = uiNumber(cross?.margin?.withdrawableQuoteCollateral?.ui);
      const mine = openOn(own), row = mine ?? openOn(cross, before && this.sub === SHARED ? before.good : this.good);
      if (row) this.sub = mine ? ACCOUNT[this.farm] : SHARED;
      const sub = row && !mine ? cross : own;
      let position = null;
      if (row) {
        const good = row.symbol as Good;
        this.watch(good);
        position = toPosition(row, await this.market(good), {
          mark: this.mark(good),
          liqUi: sub?.margin?.positions?.[good]?.liquidationPrice?.ui,
          accountCollateral: coins(sub),
          record: this.loadRecord(),
          now: this.now(),
        });
      }
      const patch: Partial<EngineState> = {
        ready: true,
        walletUsdc,
        marketUsdc: (Number.isFinite(free) ? free : coins(cross)) + this.idle().reduce((t, s) => t + coins(s), 0),
        position,
      };
      if (position) {
        patch.position = this.rentClock(position);
        patch.rent = this.rentOf(patch.position);
      }
      if (before && !position) {
        const record = this.loadRecord();
        const ended = await this.howItEnded(before, collateral);
        const at = this.now();
        const early = sumParts(before.partsClosed), inFills = ended.estimate ? early : sumParts(), builderFees = usdc6((before.builderFeesPaid ?? 0) + early.builder + ended.builderFee); // Phoenix's fills already include the parts closed earlier
        const funding = usdc6(early.funding + (record?.fundingPaid ?? before.fundingPaid) + this.accrued(before, record, at));
        const expected = this.closing?.expected ?? before.markPrice;
        const buy = before.side === "short";
        const manual = ended.reason === "manual";
        const closeSlip = manual && ended.exitPrice ? usdc6(slippageUsdc(buy, expected, ended.exitPrice, before.size)) : 0;
        patch.lastClose = {
          reason: ended.reason,
          realizedPnl: usdc6(ended.pricePnl + inFills.pnl),
          at,
          feesPaid: usdc6(ended.fees + inFills.fees - inFills.builder + builderFees),
          builderFeesPaid: builderFees,
          fundingPaid: funding,
          slippageUsdc: usdc6(before.slippageUsdc + closeSlip),
          stakeUsdc: usdc6(before.collateralUsdc + before.addedMarginUsdc + early.stake),
          partsClosed: before.partsClosed,
        };
        if (ended.reason !== "liquidated")
          patch.lastFill = {
            kind: "close",
            good: before.good,
            side: before.side,
            expectedPrice: manual ? expected : (ended.exitPrice ?? expected),
            fillPrice: ended.exitPrice ?? expected,
            size: before.size,
            feeUsdc: usdc6(ended.closeFee + ended.builderFee),
            exchangeFeeUsdc: ended.closeFee,
            builderFeeUsdc: ended.builderFee,
            slippageUsdc: closeSlip,
            slippageBps: manual && ended.exitPrice ? slippageBps(buy, expected, ended.exitPrice) : 0,
            isEstimate: ended.estimate,
            // Closes take the price: market orders, stops and take profits all fill as taker here.
            ...liquidityOf(null, ended.closeFee, before.size * (ended.exitPrice ?? expected), PAPER_TAKER_FEE),
            at,
            sent: this.closing && this.sent && before.tradeId ? { signature: this.sent, tradeId: before.tradeId, kind: "close" } : undefined,
          };
        patch.rent = null;
        this.lastVisit = null;
        this.saveRecord(null);
      }
      this.accountCollateral = collateral;
      this.set(patch);
    } catch (e) {
      if (!this.state.ready) this.set({ error: friendlyError(e) });
    } finally {
      if (!this.disposed) this.poll = setTimeout(() => void this.refresh(), this.state.position ? POLL_OPEN_MS : POLL_IDLE_MS);
    }
  }

  /**
   * The position is gone. Ask Phoenix's fill history how (a pack-up here or elsewhere, a trigger, or a liquidation)
   * and what it realized. fees and closeFee are the exchange's; builderFee is the builder fee on the closing fill. The history can lag a few seconds; until then, fall back to the last mark.
   */
  private async howItEnded(
    before: Position,
    collateral: number,
  ): Promise<{ reason: CloseReason; pricePnl: number; fees: number; closeFee: number; builderFee: number; exitPrice: number | null; estimate: boolean }> {
    for (let attempt = 0; attempt < 4 && !this.disposed; attempt++) {
      try {
        const found = closeFromFills(await this.fills(before.good, 20), before);
        if (found) {
          const notional = before.size * found.exitPrice, triggered = found.reason === "bell" || found.reason === "stopLoss";
          const inFee = triggered ? usdc6(builderPartOf(found.closeFee, notional, this.route?.rate ?? 0, PAPER_TAKER_FEE)) : 0;
          return {
            reason: this.closing ? "manual" : found.reason,
            pricePnl: found.pricePnl,
            fees: usdc6(found.fees - inFee),
            closeFee: usdc6(found.closeFee - inFee),
            builderFee: triggered ? inFee : this.closing ? usdc6(notional * this.charged) : 0,
            exitPrice: found.exitPrice,
            estimate: false,
          };
        }
      } catch {
        /* history unavailable: retry, then fall back */
      }
      await new Promise((r) => setTimeout(r, 1_500));
    }
    // History not there yet: estimate. The close fee from the taker rate, the price result from the last mark.
    const mark = this.mark(before.good) ?? before.markPrice;
    const rate = (await this.feed.getTakerFeeRate?.(before.good).catch(() => null)) ?? PAPER_TAKER_FEE;
    const closeFee = usdc6(feeOf(before.size * mark, rate));
    const paid = usdc6(before.feesPaid - (before.builderFeesPaid ?? 0)), fees = usdc6(paid + closeFee);
    const builderFee = usdc6(before.size * mark * (this.closing ? this.charged : (this.route?.rate ?? 0)));
    if (this.closing) {
      // Collateral change = price result - close fee (the open fee was already taken).
      return { reason: "manual", pricePnl: usdc6(collateral - this.closing.collateralBefore + closeFee + builderFee), fees, closeFee, builderFee, exitPrice: mark, estimate: true };
    }
    const reason = inferCloseReason(before, mark);
    if (reason === "liquidated") return { reason, pricePnl: usdc6(-before.collateralUsdc - before.addedMarginUsdc + before.feesPaid + before.fundingPaid), fees: paid, closeFee: 0, builderFee: 0, exitPrice: null, estimate: true };
    return { reason, pricePnl: usdc6(before.unrealizedPnl), fees, closeFee, builderFee, exitPrice: mark, estimate: true };
  }

  private onMark(good: Good, mark: number) {
    const p = this.state.position;
    if (!p || p.good !== good) return;
    const unrealizedPnl = pnl(p.side, p.size, p.entryPrice, mark);
    this.set({ position: { ...p, markPrice: mark, unrealizedPnl, netPnl: netPnl(unrealizedPnl, p.feesPaid, p.fundingPaid) } });
  }

  private async walletUsdcBalance(): Promise<number> {
    const { value } = await this.rpc
      .getTokenAccountsByOwner(this.authority, { mint: address(USDC_MINT) }, { encoding: "jsonParsed" })
      .send();
    let total = 0;
    for (const a of value) {
      const amount = (a.account.data as { parsed?: { info?: { tokenAmount?: { uiAmount?: number | null } } } }).parsed?.info?.tokenAmount
        ?.uiAmount;
      total += amount ?? 0;
    }
    return total;
  }

  private market(good: Good): Promise<MarketParams> {
    let m = this.markets.get(good);
    if (!m) {
      m = phoenixFetch(`${this.apiUrl}/v1/view/exchange/market/${good}`)
        .then((r) => {
          if (!r.ok) throw new Error(`Market ${good}: HTTP ${r.status}`);
          return r.json();
        })
        .then((j) => ({ symbol: good, tickSize: j.tickSize, baseLotsDecimals: j.baseLotsDecimals, marketPubkey: j.marketPubkey }));
      m.catch(() => this.markets.delete(good)); // retry next time
      this.markets.set(good, m);
    }
    return m;
  }

  // --- costs: fee receipt, rent collector ---

  /** After the opening fill: read the real fee and fill price from Phoenix's fills (estimate until they show up). */
  private async openReceipt(expected: number, tradeId: string | undefined) {
    const p = this.state.position;
    if (!p) return;
    let fill: FillInput | null = null;
    for (let attempt = 0; attempt < 3 && !fill && !this.disposed; attempt++) {
      try {
        fill = openingFill(await this.fills(p.good, 10), p.good);
      } catch {
        /* retry */
      }
      if (!fill) await sleep(1_500);
    }
    const fillPrice = fill ? Number(fill.price) : p.entryPrice;
    let fee = fill ? Number(fill.fees) : NaN;
    const estimate = !Number.isFinite(fee);
    if (estimate) fee = feeOf(p.size * p.entryPrice, (await this.feed.getTakerFeeRate?.(p.good).catch(() => null)) ?? PAPER_TAKER_FEE);
    const exchange = usdc6(fee), builder = usdc6(p.size * fillPrice * this.charged);
    fee = exchange + builder;
    const buy = p.side === "long";
    const slip = usdc6(slippageUsdc(buy, expected, fillPrice, p.size));
    const r = this.loadRecord();
    if (r) this.saveRecord({ ...r, feesPaid: usdc6(fee), builderFeesPaid: builder, feeEstimate: estimate, slippageUsdc: slip });
    const receipt: FillReceipt = {
      kind: "open",
      good: p.good,
      side: p.side,
      expectedPrice: expected,
      fillPrice,
      size: p.size,
      feeUsdc: usdc6(fee),
      exchangeFeeUsdc: exchange,
      builderFeeUsdc: builder,
      slippageUsdc: slip,
      slippageBps: slippageBps(buy, expected, fillPrice),
      isEstimate: estimate,
      ...liquidityOf(fill, exchange, p.size * fillPrice, PAPER_TAKER_FEE),
      at: this.now(),
      sent: tradeId ? { signature: tradeId, tradeId, kind: "open" } : undefined,
    };
    const cur = this.state.position;
    const position = cur ? { ...cur, tradeId, feesPaid: usdc6(fee), builderFeesPaid: builder, slippageUsdc: slip, netPnl: netPnl(cur.unrealizedPnl, usdc6(fee), cur.fundingPaid) } : null;
    this.set({ lastFill: receipt, position, rent: position ? this.rentOf(position) : null });
  }

  private async refreshFunding(good: Good) {
    const known = this.funding.get(good);
    if (known && this.now() - known.at < 60_000) return;
    try {
      const f = await this.feed.getFunding?.(good);
      if (f && Number.isFinite(f.rate) && f.intervalSec > 0) this.funding.set(good, { ...f, at: this.now() });
    } catch {
      /* keep the last rate */
    }
  }

  /** Funding accrued since the collector's last visit, from the hourly rate (an estimate). */
  private accrued(p: Position, r: LiveOpenRecord | null, at: number) {
    const f = this.funding.get(p.good);
    if (!f || !r) return 0;
    return fundingOf(p.side, p.size * p.entryPrice, f.rate, (at - (r.rentLastAt ?? r.openedAt)) / 1000, f.intervalSec);
  }

  /** The collector's clock: on each visit, add what accrued to the record and to the position. */
  private rentClock(p: Position): Position {
    void this.refreshFunding(p.good);
    const r = this.loadRecord();
    const at = this.now();
    if (r && r.good === p.good && at >= (r.rentNextAt ?? Infinity) && this.funding.has(p.good)) {
      const amount = this.accrued(p, r, at);
      const fundingPaid = usdc6((r.fundingPaid ?? 0) + amount);
      this.saveRecord({ ...r, fundingPaid, rentLastAt: at, rentNextAt: at + RENT_VISIT_SEC * 1000 });
      this.lastVisit = { amountUsdc: amount, at };
      return { ...p, fundingPaid, netPnl: netPnl(p.unrealizedPnl, p.feesPaid, fundingPaid) };
    }
    return p;
  }

  private rentOf(p: Position): RentState {
    const f = this.funding.get(p.good), r = this.loadRecord();
    return {
      perHourUsdc: f ? rentPerHour(p.side, p.size * p.entryPrice, f.rate, f.intervalSec) : 0,
      nextVisitAt: r?.rentNextAt ?? this.now() + RENT_VISIT_SEC * 1000,
      lastVisit: this.lastVisit,
      isEstimate: true, // Phoenix exposes the rate; per-position funding here is computed from it
    };
  }

  // --- stop loss and bell: on-exchange conditional (trigger) orders ---

  private async conditionalAccount() {
    const traderAccount = (await this.client.pda.getTraderAddress({
      authority: this.authority,
      traderPdaIndex: 0,
      subaccountIndex: this.sub,
    })) as TraderAddress;
    const conditional = await this.client.pda.getConditionalOrdersAddress({ traderAccount });
    const { value } = await this.rpc.getAccountInfo(conditional, { encoding: "base64" }).send();
    const b64 = value?.data?.[0];
    const collection = b64 ? decodeConditionalOrderCollection(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))) : null;
    return { traderAccount, conditional, collection };
  }

  /** Cancel every active trigger pair for this good. */
  private async cancelTriggerIxs(good: Good, acct?: Awaited<ReturnType<PhoenixEngine["conditionalAccount"]>>): Promise<Instruction[]> {
    const a = acct ?? (await this.conditionalAccount());
    if (!a.collection) return [];
    const m = await this.market(good);
    const assetId = await this.assetId(good);
    return a.collection.activeOrderIndices
      .filter((i) => a.collection!.orders[i]?.assetId === assetId)
      .map((i) =>
        buildCancelConditionalOrderIx({
          traderAccount: a.traderAccount,
          traderWallet: this.authority,
          orderbook: address(m.marketPubkey) as MarketAddress,
          traderConditionalOrders: a.conditional as Address,
          conditionalOrderIndex: i,
          disableFirst: true,
          disableSecond: true,
        }),
      );
  }

  private assetIds: Partial<Record<Good, number>> = {};
  private async assetId(good: Good): Promise<number> {
    if (this.assetIds[good] == null) {
      const j = await phoenixFetch(`${this.apiUrl}/v1/view/exchange/market/${good}`).then((r) => r.json());
      this.assetIds[good] = Number(j.assetId);
    }
    return this.assetIds[good]!;
  }

  /** One transaction: cancel the old pair, create the account the first time, place the new pair (if any). */
  private async replaceTriggers(stop: number | null, takeProfit: number | null) {
    const p = this.requirePosition();
    const m = await this.market(p.good);
    const acct = await this.conditionalAccount();
    const ixs: Instruction[] = await this.cancelTriggerIxs(p.good, acct);
    if (stop != null || takeProfit != null) {
      const params = { tickSize: m.tickSize, baseLotsDecimals: m.baseLotsDecimals };
      const triggers = buildTakeProfitStopLossTriggerOrders({
        primarySide: p.side === "long" ? PhoenixSide.Bid : PhoenixSide.Ask,
        stopLossPrice: stop == null ? null : priceUsdToTicksWithMarketParams(stop, params),
        takeProfitPrice: takeProfit == null ? null : priceUsdToTicksWithMarketParams(takeProfit, params),
      });
      if (!acct.collection) ixs.push(await this.client.ixs.buildCreateConditionalOrdersAccount({ ...this.who(), capacity: 8 }));
      ixs.push(
        await this.client.ixs.buildPlacePositionConditionalOrder({
          ...this.who(),
          symbol: phoenixSymbol(p.good),
          greaterTriggerOrder: triggers.greaterTriggerOrder,
          lessTriggerOrder: triggers.lessTriggerOrder,
          sizePercent: 100,
        }),
      );
    }
    if (ixs.length > 0) await this.sendOrder(ixs, true);
  }

  // --- transactions ---

  /** Check with Phoenix's records that the builder is registered, active and within the published ceiling. If not, orders go plain. */
  private async loadRoute(cfg: BuilderConfig) {
    if (!cfg.enabled || !cfg.authority || cfg.authority === this.wallet.address) return;
    try {
      const state = await flight.getFlightBuilderStateAddress(address(cfg.authority) as Authority);
      const { value } = await this.rpc.getAccountInfo(state, { encoding: "base64" }).send();
      const b = value && flight.decodeBuilderState(Uint8Array.from(atob(value.data[0]), (c) => c.charCodeAt(0)));
      if (!b?.isActive || Number(b.feeBps) > MAX_BUILDER_BPS) throw new Error(b ? `inactive, or above ${MAX_BUILDER_BPS} bps` : "not registered");
      this.builderAuthority = b.authorityKey;
      this.route = { traderKey: b.traderKey, rate: Number(b.feeBps) / 10_000 };
      this.set({ builderRate: this.route.rate });
    } catch (e) {
      console.warn("Builder route is off for this session", e);
    }
  }
  private builderAuthority: Authority | null = null;

  /** Every order goes through here. protects: it closes or guards a position, so it must get through even when the builder route is broken. */
  private async sendOrder(ixs: readonly Instruction[], protects: boolean) {
    this.charged = 0;
    this.sent = null;
    const limit = buildSetComputeUnitLimitIx(ORDER_COMPUTE_UNITS), plain = [limit, ...ixs];
    const route = this.route, builderAuthority = this.builderAuthority;
    if (!route || !builderAuthority) return this.send(plain);
    let tries = 0;
    await sendRouted<readonly Instruction[]>({
      plain,
      protects,
      routed: async () => [
        limit,
        ...(await Promise.all(
          ixs.map((ix) =>
            flight.wrapInstructionWithFlight({
              phoenixInstruction: ix as Parameters<typeof flight.wrapInstructionWithFlight>[0]["phoenixInstruction"],
              signer: this.authority,
              phoenixProgramAddress: this.client.pda.getProgramAddress(),
              flight: { builderAuthority },
              resolveFeeCollectorTraderAddress: async () => route.traderKey,
            }),
          ),
        )),
      ],
      simulate: (tx) => this.simulate(tx),
      send: (tx, charged) => {
        this.charged = charged ? route.rate : 0;
        if (tries++) this.set({ busy: this.wallet.oneTap ? "Trying again: the first try did not go through" : "Approve once more: the first try did not go through" });
        return this.send(tx);
      },
      failedForSure: (e) => e instanceof FailedOnChain || isSolanaError(e, SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE),
      routeDown: () => new PlainError("Phoenix's order route is not working right now. Nothing was traded; try again in a moment."),
    });
  }

  private async simulate(ixs: readonly Instruction[]) {
    const wire = bytesToBase64(new Uint8Array(await this.compile(ixs)));
    const { value } = await this.rpc
      .simulateTransaction(wire as Parameters<Rpc["simulateTransaction"]>[0], { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" })
      .send();
    if (value.err) throw Object.assign(new Error("the order would fail"), { logs: value.logs, context: JSON.stringify(value.err, bigintSafe) });
  }

  /** A v0 transaction with the wallet as fee payer, unsigned. */
  private async compile(ixs: readonly Instruction[]) {
    const { value: bh } = await this.rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (tx) => setTransactionMessageFeePayer(this.authority, tx),
      (tx) => setTransactionMessageLifetimeUsingBlockhash(bh, tx),
      (tx) => appendTransactionMessageInstructions(ixs, tx),
    );
    return getTransactionEncoder().encode(compileTransaction(message));
  }

  /** Have the wallet sign. Returns base64 wire bytes. */
  private async sign(ixs: readonly Instruction[]): Promise<string> {
    const unsigned = await this.compile(ixs);
    if (!this.wallet.oneTap && !this.state.busy?.startsWith("Approve") && !this.state.busy?.startsWith("First-time")) this.set({ busy: "Waiting for your wallet…" });
    return bytesToBase64(await this.wallet.signTransaction(new Uint8Array(unsigned)));
  }

  /** Sign, send, wait for confirmation, then re-read Phoenix so the scene changes only after the chain did. */
  private async send(ixs: readonly Instruction[]) {
    const wire = await this.sign(ixs);
    this.set({ busy: "Waiting for the network…" });
    const sig = await this.rpc
      .sendTransaction(wire as Parameters<Rpc["sendTransaction"]>[0], { encoding: "base64", preflightCommitment: "confirmed" })
      .send();
    this.sent = sig;
    await this.confirm(sig);
    await this.settleRefresh();
  }

  private async confirm(sig: string) {
    const deadline = this.now() + CONFIRM_TIMEOUT_MS;
    while (this.now() < deadline) {
      const { value } = await this.rpc.getSignatureStatuses([sig as Signature]).send();
      const st = value[0];
      if (st?.err) throw new FailedOnChain(`Transaction failed on chain: ${JSON.stringify(st.err, bigintSafe)}`);
      if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") return;
      await sleep(1000);
    }
    throw new Error(`Not confirmed after 60 s: ${sig}`);
  }

  /** Phoenix's API can lag the chain by a moment: re-read until the snapshot reflects the change (max ~6 s). */
  private async settleRefresh() {
    const before = JSON.stringify([this.state.position?.size, this.state.position?.stopPrice, this.state.position?.takeProfitPrice, this.state.marketUsdc, this.state.walletUsdc]);
    for (let i = 0; i < 6; i++) {
      await this.refresh(0);
      const after = JSON.stringify([this.state.position?.size, this.state.position?.stopPrice, this.state.position?.takeProfitPrice, this.state.marketUsdc, this.state.walletUsdc]);
      if (after !== before) return;
      await sleep(1000);
    }
  }

  // --- helpers ---

  /** Run an action: busy while it runs, plain error on failure (also thrown, like the paper engine). */
  private async action(label: string, fn: () => Promise<void>): Promise<void> {
    if (this.state.busy) throw new Error("Busy");
    if (this.account.busy) {
      this.set({ error: "Another farm's order is still going through. One moment." });
      throw new Error("Busy");
    }
    this.account.busy = true;
    this.set({ busy: label, error: null });
    try {
      await fn();
      this.set({ busy: null });
    } catch (e) {
      const message = e instanceof PlainError ? e.message : friendlyError(e);
      if (!(e instanceof PlainError)) console.error(label, e);
      this.set({ busy: null, error: message });
      throw new Error(message);
    } finally {
      this.account.busy = false;
      for (const x of this.account.engines) if (x !== this) void x.refresh(POLL_OPEN_MS); // the coins moved
    }
  }

  private check(cond: boolean, message: string): asserts cond {
    if (!cond) throw new PlainError(message);
  }

  private requirePosition() {
    const p = this.state.position;
    this.check(p != null, "Your trader is at home. Send them to market first.");
    return p!;
  }

  /** A trade on the shared account keeps the record the one-trade version made for it. */
  private recordKey = () => `${RECORD_KEY}.${this.wallet.address}${this.sub === SHARED ? "" : `.${this.farm}`}`;

  private saveRecord(r: LiveOpenRecord | null) {
    try {
      const key = this.recordKey();
      if (r) this.storage?.setItem(key, JSON.stringify(r));
      else this.storage?.removeItem(key);
    } catch {
      /* storage blocked: the engine falls back to account collateral */
    }
  }

  private loadRecord(): LiveOpenRecord | null {
    try {
      const raw = this.storage?.getItem(this.recordKey());
      if (!raw) return null;
      const r = JSON.parse(raw) as LiveOpenRecord;
      return { ...r, addedMarginUsdc: r.addedMarginUsdc ?? legacyMargin(r) };
    } catch {
      return null;
    }
  }

  private set(patch: Partial<EngineState>) {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l(this.state);
  }
}

/** A message already written for the player. */
class PlainError extends Error {}
/** The transaction landed and failed: nothing in it happened. */
class FailedOnChain extends Error {}

/** An order size as Phoenix wants it written. Some markets count in hundreds of units. */
const units = (lots: number, m: MarketParams) => lotsToUnits(lots, m).toFixed(Math.max(0, m.baseLotsDecimals));

const registerToKit = (ix: RegisterIxInstruction): Instruction => ({
  programAddress: address(ix.programId),
  accounts: ix.keys.map((k) => ({
    address: address(k.pubkey),
    role: k.isSigner
      ? k.isWritable
        ? AccountRole.WRITABLE_SIGNER
        : AccountRole.READONLY_SIGNER
      : k.isWritable
        ? AccountRole.WRITABLE
        : AccountRole.READONLY,
  })),
  data: Uint8Array.from(ix.data),
});

const toMicro = (usdc: number, rounding: "round" | "floor" = "round") =>
  BigInt(rounding === "floor" ? Math.floor(usdc * 1e6 + 1e-6) : Math.round(usdc * 1e6));
const bytesToBase64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const bigintSafe = (_: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Money to 1e-6 USDC, fees included; never -0. */
const usdc6 = (x: number) => Math.round(x * 1e6) / 1e6 + 0;
const fmt = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: 2 });

function defaultStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}
