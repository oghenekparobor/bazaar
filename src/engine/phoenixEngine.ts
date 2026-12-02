// Live engine (SPEC.md "Live engine"): real orders on Phoenix perps, signed by the player's wallet.
// Built from the step 3 and step 12 spikes on /spike. Every action is one wallet approval:
//   loadCoins     first time: register (Phoenix submits it), then deposit. After that: deposit.
//   open          market order, size = collateral * leverage / mark, in whole lots.
//   setGutter  cancel the old trigger pair and place the new one (stop loss and take profit share one).
//   setBell       same transaction shape as setGutter.
//   close         cancel the trigger pair and send a reduce-only market order.
// State comes from the Phoenix trader snapshot (polled) plus the live mark from the price feed.

import { VersionedTransaction } from "@solana/web3.js";
import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createSolanaRpc,
  createTransactionMessage,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type Instruction,
  type Signature,
} from "@solana/kit";
import {
  buildCancelConditionalOrderIx,
  buildTakeProfitStopLossTriggerOrders,
  createPhoenixClient,
  decodeConditionalOrderCollection,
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
  closeFromFills,
  friendlyError,
  inferCloseReason,
  lotsToUnits,
  sizeInLots,
  toPosition,
  uiNumber,
  type FillInput,
  type LiveOpenRecord,
  type MarketParams,
} from "./phoenixMapping";
import { GOODS, type CloseReason, type EngineState, type Good, type OpenParams, type Position, type PriceFeed, type TradingEngine } from "./types";

/** What the engine needs from the connected wallet. The React layer adapts wallet-adapter to this. */
export interface WalletPort {
  address: string;
  signTransaction(tx: VersionedTransaction): Promise<VersionedTransaction>;
}

export interface PhoenixEngineOptions {
  apiUrl?: string;
  rpcUrl: string;
  storage?: Storage | null;
  now?: () => number;
}

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const RECORD_KEY = "bazaar.live.v1";
const POLL_OPEN_MS = 3_000;
const POLL_IDLE_MS = 15_000;
const CONFIRM_TIMEOUT_MS = 60_000;

type Rpc = ReturnType<typeof createSolanaRpc>;

export class PhoenixEngine implements TradingEngine {
  private state: EngineState = {
    mode: "live",
    ready: false,
    busy: null,
    walletUsdc: 0,
    marketUsdc: 0,
    position: null,
    lastClose: null,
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
  private registered: boolean | null = null; // null until the first snapshot
  private accountCollateral = 0;
  private poll: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  /** Set while this engine closes the position itself, so the vanish is read as "manual". */
  private closing: { collateralBefore: number } | null = null;

  constructor(
    private readonly feed: PriceFeed,
    private readonly wallet: WalletPort,
    opts: PhoenixEngineOptions,
  ) {
    this.apiUrl = opts.apiUrl ?? "https://perp-api.phoenix.trade";
    this.client = createPhoenixClient({ apiUrl: this.apiUrl, rpcUrl: opts.rpcUrl });
    this.rpc = createSolanaRpc(opts.rpcUrl);
    this.storage = opts.storage === undefined ? defaultStorage() : opts.storage;
    this.now = opts.now ?? Date.now;
    this.authority = address(wallet.address) as Authority;
    for (const good of GOODS) {
      this.unsubs.push(
        feed.subscribe(good, (t) => {
          this.marks.set(good, t.mark);
          this.onMark(good, t.mark);
        }),
      );
    }
    void this.refresh();
  }

  /** True once the first snapshot shows this wallet has no Phoenix trading account yet. */
  get needsSetup(): boolean {
    return this.registered === false;
  }

  // --- TradingEngine ---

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
        this.set({ busy: "First-time setup: approve 1 of 2 in your wallet" });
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
        this.set({ busy: "Approve 2 of 2: move the coins to market" });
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
      await this.send(instructions);
    });
  }

  async open(params: OpenParams): Promise<void> {
    return this.action("Sending the trader", async () => {
      const { good, side, collateralUsdc, leverage } = params;
      this.check(!this.state.position, "Your trader is already at a stall. Pack up first.");
      this.check(collateralUsdc > 0, "Load some coins first.");
      this.check(collateralUsdc <= this.state.marketUsdc + 1e-9, `Only ${fmt(this.state.marketUsdc)} USDC is at the market. Load more coins first.`);
      const max = await this.feed.getMaxLeverage(good);
      this.check(leverage >= 1 && leverage <= max, `This market allows at most ${max}x.`);
      const mark = this.marks.get(good);
      this.check(mark != null, "Waiting for a live price. Try again in a moment.");
      const m = await this.market(good);
      const lots = sizeInLots(collateralUsdc, leverage, mark!, m);
      this.check(lots >= 1, `That is below Phoenix's smallest ${GOOD_WORD[good]} order (${lotsToUnits(1, m)} ${good}). Load more coins or a bigger load.`);
      const orderPacket = await this.client.orderPackets.buildMarketOrderPacket({
        symbol: good,
        side: side === "long" ? PhoenixSide.Bid : PhoenixSide.Ask,
        baseUnits: lotsToUnits(lots, m).toFixed(m.baseLotsDecimals),
      });
      const ix = await this.client.ixs.buildPlaceMarketOrder({ authority: this.authority, symbol: phoenixSymbol(good), orderPacket });
      this.saveRecord({ good, side, collateralUsdc, leverage, openedAt: this.now() });
      try {
        await this.send([ix]);
      } catch (e) {
        this.saveRecord(null);
        throw e;
      }
      this.check(this.state.position != null, "The order did not fill. Nothing was traded; try again.");
    });
  }

  async setGutter(price: number | null): Promise<void> {
    return this.action("Digging the gutter", async () => {
      const p = this.requirePosition();
      if (price != null) {
        this.check(price > 0, "Pick a gutter price above zero.");
        const ok = p.side === "long" ? price < p.markPrice : price > p.markPrice;
        this.check(ok, `The gutter must be ${p.side === "long" ? "below" : "above"} the current price (${fmt(p.markPrice)}).`);
      }
      await this.replaceTriggers(price, p.takeProfitPrice);
    });
  }

  async setBell(price: number | null): Promise<void> {
    return this.action("Hanging the bell", async () => {
      const p = this.requirePosition();
      if (price != null) {
        this.check(price > 0, "Pick a bell price above zero.");
        const ok = p.side === "long" ? price > p.markPrice : price < p.markPrice;
        this.check(ok, `The bell must be ${p.side === "long" ? "above" : "below"} the current price (${fmt(p.markPrice)}).`);
      }
      await this.replaceTriggers(p.stopPrice, price);
    });
  }

  async close(): Promise<void> {
    return this.action("Packing up", async () => {
      const p = this.requirePosition();
      const m = await this.market(p.good);
      const lots = Math.round(p.size * 10 ** m.baseLotsDecimals);
      const orderPacket = await this.client.orderPackets.buildMarketOrderPacket({
        symbol: p.good,
        side: p.side === "long" ? PhoenixSide.Ask : PhoenixSide.Bid,
        baseUnits: lotsToUnits(lots, m).toFixed(m.baseLotsDecimals),
        orderFlags: OrderFlags.ReduceOnly,
      });
      const ixs: Instruction[] = [
        ...(await this.cancelTriggerIxs(p.good)), // no stray stop loss or take profit left behind
        await this.client.ixs.buildPlaceMarketOrder({ authority: this.authority, symbol: phoenixSymbol(p.good), orderPacket }),
      ];
      this.closing = { collateralBefore: this.accountCollateral };
      try {
        await this.send(ixs);
      } finally {
        this.closing = null;
      }
    });
  }

  dispose(): void {
    this.disposed = true;
    for (const off of this.unsubs.splice(0)) off();
    if (this.poll) clearTimeout(this.poll);
    this.listeners.clear();
  }

  // --- trader state ---

  /** Re-read Phoenix and the wallet, then derive the game state. Detects endings we did not cause. */
  private async refresh(): Promise<void> {
    if (this.disposed) return;
    if (this.poll) clearTimeout(this.poll);
    try {
      const [snap, walletUsdc] = await Promise.all([
        this.client.api.traders().getTraderStateSnapshot(this.authority, { traderPdaIndex: 0 }),
        this.walletUsdcBalance(),
      ]);
      const sub = snap.snapshot.subaccounts?.[0];
      this.registered = sub != null;
      const before = this.state.position;
      const collateral = sub ? Number(sub.collateral) / 1e6 : 0;
      const free = uiNumber(sub?.margin?.withdrawableQuoteCollateral?.ui);
      const row = sub?.positions?.find((r) => GOODS.includes(r.symbol as Good) && Number(r.basePositionLots) !== 0);
      let position = null;
      if (row) {
        const good = row.symbol as Good;
        position = toPosition(row, await this.market(good), {
          mark: this.marks.get(good),
          liqUi: sub?.margin?.positions?.[good]?.liquidationPrice?.ui,
          accountCollateral: collateral,
          record: this.loadRecord(),
          now: this.now(),
        });
      }
      const patch: Partial<EngineState> = {
        ready: true,
        walletUsdc,
        marketUsdc: Number.isFinite(free) ? free : collateral,
        position,
      };
      if (before && !position) {
        patch.lastClose = { ...(await this.howItEnded(before, collateral)), at: this.now() };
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
   * and what it realized after fees. The history can lag a few seconds; until then, fall back to the last mark.
   */
  private async howItEnded(before: Position, collateral: number): Promise<{ reason: CloseReason; realizedPnl: number }> {
    for (let attempt = 0; attempt < 4 && !this.disposed; attempt++) {
      try {
        const res = await this.client.api.trades().getTraderTradesHistory(this.authority, { pdaIndex: 0, marketSymbol: before.good, limit: 20 });
        const found = closeFromFills(res.data as unknown as FillInput[], before);
        if (found) return { reason: this.closing ? "manual" : found.reason, realizedPnl: found.realizedPnl };
      } catch {
        /* history unavailable: retry, then fall back */
      }
      await new Promise((r) => setTimeout(r, 1_500));
    }
    if (this.closing) return { reason: "manual", realizedPnl: usdc6(collateral - this.closing.collateralBefore) };
    const reason = inferCloseReason(before, this.marks.get(before.good) ?? before.markPrice);
    return { reason, realizedPnl: reason === "liquidated" ? -before.collateralUsdc : usdc6(before.unrealizedPnl) };
  }

  private onMark(good: Good, mark: number) {
    const p = this.state.position;
    if (!p || p.good !== good) return;
    const unrealizedPnl = (p.side === "long" ? 1 : -1) * p.size * (mark - p.entryPrice);
    this.set({ position: { ...p, markPrice: mark, unrealizedPnl } });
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
      m = fetch(`${this.apiUrl}/v1/view/exchange/market/${good}`)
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

  // --- gutter and bell: on-exchange conditional (trigger) orders ---

  private async conditionalAccount() {
    const traderAccount = (await this.client.pda.getTraderAddress({
      authority: this.authority,
      traderPdaIndex: 0,
      subaccountIndex: 0,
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
      const j = await fetch(`${this.apiUrl}/v1/view/exchange/market/${good}`).then((r) => r.json());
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
      if (!acct.collection) ixs.push(await this.client.ixs.buildCreateConditionalOrdersAccount({ authority: this.authority, capacity: 8 }));
      ixs.push(
        await this.client.ixs.buildPlacePositionConditionalOrder({
          authority: this.authority,
          symbol: phoenixSymbol(p.good),
          greaterTriggerOrder: triggers.greaterTriggerOrder,
          lessTriggerOrder: triggers.lessTriggerOrder,
          sizePercent: 100,
        }),
      );
    }
    if (ixs.length > 0) await this.send(ixs);
  }

  // --- transactions ---

  /** Build a v0 transaction with the wallet as fee payer and have the wallet sign it. Returns base64 wire bytes. */
  private async sign(ixs: readonly Instruction[]): Promise<string> {
    const { value: bh } = await this.rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (tx) => setTransactionMessageFeePayer(this.authority, tx),
      (tx) => setTransactionMessageLifetimeUsingBlockhash(bh, tx),
      (tx) => appendTransactionMessageInstructions(ixs, tx),
    );
    const unsigned = getTransactionEncoder().encode(compileTransaction(message));
    if (!this.state.busy?.startsWith("Approve") && !this.state.busy?.startsWith("First-time")) this.set({ busy: "Waiting for your wallet…" });
    const signed = await this.wallet.signTransaction(VersionedTransaction.deserialize(new Uint8Array(unsigned)));
    return bytesToBase64(signed.serialize());
  }

  /** Sign, send, wait for confirmation, then re-read Phoenix so the scene changes only after the chain did. */
  private async send(ixs: readonly Instruction[]) {
    const wire = await this.sign(ixs);
    this.set({ busy: "Waiting for the network…" });
    const sig = await this.rpc
      .sendTransaction(wire as Parameters<Rpc["sendTransaction"]>[0], { encoding: "base64", preflightCommitment: "confirmed" })
      .send();
    await this.confirm(sig);
    await this.settleRefresh();
  }

  private async confirm(sig: string) {
    const deadline = this.now() + CONFIRM_TIMEOUT_MS;
    while (this.now() < deadline) {
      const { value } = await this.rpc.getSignatureStatuses([sig as Signature]).send();
      const st = value[0];
      if (st?.err) throw new Error(`Transaction failed on chain: ${JSON.stringify(st.err, bigintSafe)}`);
      if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") return;
      await sleep(1000);
    }
    throw new Error(`Not confirmed after 60 s: ${sig}`);
  }

  /** Phoenix's API can lag the chain by a moment: re-read until the snapshot reflects the change (max ~6 s). */
  private async settleRefresh() {
    const before = JSON.stringify([this.state.position?.size, this.state.position?.stopPrice, this.state.position?.takeProfitPrice, this.state.marketUsdc, this.state.walletUsdc]);
    for (let i = 0; i < 6; i++) {
      await this.refresh();
      const after = JSON.stringify([this.state.position?.size, this.state.position?.stopPrice, this.state.position?.takeProfitPrice, this.state.marketUsdc, this.state.walletUsdc]);
      if (after !== before) return;
      await sleep(1000);
    }
  }

  // --- helpers ---

  /** Run an action: busy while it runs, plain error on failure (also thrown, like the paper engine). */
  private async action(label: string, fn: () => Promise<void>): Promise<void> {
    if (this.state.busy) throw new Error("Busy");
    this.set({ busy: label, error: null });
    try {
      await fn();
      this.set({ busy: null });
    } catch (e) {
      const message = e instanceof PlainError ? e.message : friendlyError(e);
      if (!(e instanceof PlainError)) console.error(label, e);
      this.set({ busy: null, error: message });
      throw new Error(message);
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

  private saveRecord(r: LiveOpenRecord | null) {
    try {
      const key = `${RECORD_KEY}.${this.wallet.address}`;
      if (r) this.storage?.setItem(key, JSON.stringify(r));
      else this.storage?.removeItem(key);
    } catch {
      /* storage blocked: the engine falls back to account collateral */
    }
  }

  private loadRecord(): LiveOpenRecord | null {
    try {
      const raw = this.storage?.getItem(`${RECORD_KEY}.${this.wallet.address}`);
      return raw ? (JSON.parse(raw) as LiveOpenRecord) : null;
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

const GOOD_WORD: Record<Good, string> = { SOL: "meat", BTC: "fish", ETH: "grain" };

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
