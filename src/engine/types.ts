// The trading contract from SPEC.md ("Trading interface"). Both engines implement it,
// so the game behaves the same in Paper and Live. Change it here first, then in the spec.

/** A market symbol, as Phoenix names it: "SOL", "NVDA", "GOLD". */
export type Good = string;
/** A place in the game that holds one trade at a time (SPEC-UPDATE-2.md). Which market it trades is the player's choice. */
export type FarmId = "lumber" | "meat" | "gold";
export type Side = "long" | "short";
export type Mode = "paper" | "live";
export type CloseReason = "manual" | "stopLoss" | "bell" | "liquidated";

/** The markets the farms start with. */
export const GOODS: readonly Good[] = ["SOL", "BTC", "ETH"];
export const FARM_IDS: readonly FarmId[] = ["lumber", "meat", "gold"];
export const DEFAULT_ASSIGNMENTS: Readonly<Record<FarmId, Good>> = { gold: "SOL", lumber: "BTC", meat: "ETH" };

export type AssetClass = "crypto" | "equity" | "etf" | "commodity" | "fx";

/** One market from Phoenix's live list. */
export interface MarketInfo {
  symbol: Good;
  name: string;
  assetClass: AssetClass;
  /** Phoenix's own maximum. The game caps it at MAX_GAME_LEVERAGE. */
  maxLeverage: number;
  takerFeeRate: number;
  /** What a resting order (a trap) pays when it fills. */
  makerFeeRate: number;
  /** Keeps hours: outside them Phoenix holds the price within closedBoundPct of the last outside price. Trading goes on. */
  hasHours: boolean;
  isOpen: boolean;
  nextChangeAt: number | null; // ms, when it next opens or closes
  closedBoundPct: number | null;
  mark: number | null;
  /** Change since a day ago, as a share. */
  dayChange: number | null;
  /** When the company reports its results, and whether before or after the trading day. */
  earnings?: { at: number; hour: "before" | "after" | null }[];
}

export interface Position {
  good: Good;
  side: Side;
  /** How the trade opened: a sprung trap (maker) or straight away (taker). Unknown on trades opened elsewhere. */
  openLiquidity?: FillLiquidity;
  collateralUsdc: number;
  leverage: number;
  size: number; // in units of the good
  entryPrice: number;
  markPrice: number;
  liqPrice: number;
  unrealizedPnl: number; // USDC
  stopPrice: number | null;
  takeProfitPrice: number | null;
  openedAt: number; // ms
  // --- SPEC-ADDONS.md: costs and added margin ---
  addedMarginUsdc: number; // total added since open
  feesPaid: number; // USDC, fees charged so far on this position, exchange and builder together
  builderFeesPaid?: number; // the builder part of feesPaid
  fundingPaid: number; // USDC, positive = paid, negative = received
  netPnl: number; // unrealizedPnl - feesPaid - fundingPaid
  slippageUsdc: number; // slippage so far (open fill); already inside unrealizedPnl
  /** Shares closed early. The fields above describe only what is still open. */
  partsClosed?: PartClose[];
  /** Live, opened in this game: signature of the opening transaction. */
  tradeId?: string;
}

/** A share of the position closed while the rest stayed open. */
export interface PartClose {
  share: number; // of the size at that moment
  size: number;
  stakeUsdc: number;
  realizedPnl: number; // price result
  feesPaid: number; // this close, plus its share of earlier fees
  builderFeesPaid?: number;
  fundingPaid: number;
  backUsdc: number; // returned to the trading balance
  at: number;
}

/** One fill (SPEC-ADDONS.md "Interface additions"). The scene plays it once, keyed on `at`. */
/** Whether a fill rested and waited (maker: a trap) or took the price on offer (taker: everything else). */
export type FillLiquidity = "maker" | "taker";

export interface FillReceipt {
  kind: "open" | "close";
  good: Good;
  side: Side;
  expectedPrice: number;
  fillPrice: number;
  size: number;
  feeUsdc: number; // exchangeFeeUsdc + builderFeeUsdc
  exchangeFeeUsdc: number;
  builderFeeUsdc: number;
  slippageUsdc: number;
  slippageBps: number;
  isEstimate: boolean; // true when the fee was computed, not reported
  /** Maker for a trap that filled while resting, taker otherwise (SPEC-UPDATE-4.md Part B). */
  liquidity: FillLiquidity;
  /** The exchange rate actually applied to this fill. */
  feeRate: number;
  at: number; // ms
  /** Live, sent by this game for a trade it opened. */
  sent?: { signature: string; tradeId: string; kind: "open" | "increase" | "partClose" | "close" };
}

/** One rent collector visit (funding). The scene plays it once, keyed on `at`. */
export interface RentVisit {
  amountUsdc: number; // positive = paid, negative = received
  at: number; // ms
}

export interface RentState {
  perHourUsdc: number; // positive = paying
  nextVisitAt: number; // ms
  lastVisit: RentVisit | null;
  isEstimate: boolean;
}

export interface LastClose {
  reason: CloseReason;
  realizedPnl: number; // price result, from entry and exit prices
  at: number;
  feesPaid: number; // open plus close
  builderFeesPaid: number; // the builder part of feesPaid
  fundingPaid: number;
  slippageUsdc: number; // open plus close
  /** Coins put in: load plus added margin. */
  stakeUsdc: number;
  /** Shares closed earlier. Already inside every number above. */
  partsClosed?: PartClose[];
}

/** Something that happened to a paper account, told to whoever keeps the player's record. */
export type LedgerEvent =
  | { type: "fill"; kind: "open" | "increase" | "partClose"; position: Position; fill: FillReceipt }
  | { type: "coins"; kind: "deposit" | "withdrawal" | "margin"; usdc: number; balanceUsdc: number; at: number }
  | { type: "funding"; good: Good; usdc: number; at: number }
  /** The stop loss and take profit in place from now on. */
  | { type: "guards"; position: Position; at: number }
  | { type: "closed"; position: Position; exitPrice: number; close: LastClose; fill: FillReceipt | null; balanceUsdc: number };

export interface EngineState {
  mode: Mode;
  ready: boolean; // prices flowing, wallet connected if live
  busy: string | null; // e.g. "Waiting for wallet", null when idle
  walletUsdc: number; // coins at home
  marketUsdc: number; // coins deposited and free to load
  position: Position | null;
  lastClose: LastClose | null;
  lastFill: FillReceipt | null;
  rent: RentState | null; // null when no position is open
  /** Builder fee charged on each fill right now, as a share of notional. 0 when it is off. */
  builderRate: number;
  error: string | null; // plain-language message for the HUD
  /** A trap waiting for its price. Its coins are not in marketUsdc. Paper only for now. */
  trap?: Trap | null;
}

/**
 * A trap (expansion spec "Traps", SPEC-UPDATE-4.md Part B): a resting order that opens the trade only if the price comes
 * to it. Its collateral is reserved while it waits; it pays the maker fee and no slippage when it fills.
 */
export interface Trap {
  good: Good;
  side: Side;
  /** A long's trap waits below the price, a short's above. */
  price: number;
  collateralUsdc: number;
  leverage: number;
  stopPrice: number | null;
  takeProfitPrice: number | null;
  setAt: number;
}
export type TrapParams = Omit<Trap, "setAt">;

export interface OpenParams {
  good: Good;
  side: Side;
  collateralUsdc: number;
  leverage: number;
  /** Mark shown to the player at click time (for the slippage: slippage). Defaults to the engine's mark. */
  expectedPrice?: number;
}

export interface TradingEngine {
  /** Live only: this wallet has no trading account yet. */
  readonly needsSetup?: boolean;
  /** The market this engine trades (SPEC-UPDATE-1.md: one engine per farm). Rejects while a position is open. */
  assign(good: Good): void;
  getState(): EngineState;
  subscribe(listener: (s: EngineState) => void): () => void;
  loadCoins(usdc: number): Promise<void>; // deposit; first-time setup in live
  takeCoinsHome(usdc: number): Promise<void>; // withdraw
  open(params: OpenParams): Promise<void>;
  setStopLoss(price: number | null): Promise<void>;
  setBell(price: number | null): Promise<void>;
  /** Stop loss and bell together, in one step (one wallet approval in Live). */
  setGuards(stop: number | null, takeProfit: number | null): Promise<void>;
  /** Pack up. expectedPrice: the mark the player saw when they clicked. */
  close(expectedPrice?: number): Promise<void>;
  /** Added margin: add coins to the open position's margin. */
  addMargin(usdc: number): Promise<void>;
  /** Add size at market without adding coins. */
  addSize(size: number, expectedPrice?: number): Promise<void>;
  /** Close a share (0 to 1) of the position at market. */
  closePart(share: number, expectedPrice?: number): Promise<void>;
  /** Set a trap. Refused with a trade or a trap already on this farm, or when the price is already there. */
  setTrap?(t: TrapParams): Promise<void>;
  /** Take the trap back: its coins return to the market. */
  pickUpTrap?(): Promise<void>;
  dispose(): void;
}

export interface PriceTick {
  good: Good;
  mark: number;
  change60s: number;
  at: number;
}

export interface Candle {
  time: number; // ms
  close: number; // mark close
}

export type Timeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";
export const TIMEFRAMES: readonly Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d"];
export const TIMEFRAME_MS: Record<Timeframe, number> = { "1m": 60_000, "5m": 300_000, "15m": 900_000, "1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000 };

/** One candle of the mark price. time is its start, in ms. */
export interface Ohlc {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

/** How much can be traded right now without moving the price (SPEC-CORRECTION-1.md, build step C6). */
export type LiquidityLevel = "deep" | "normal" | "thin" | "unknown";

export interface Liquidity {
  level: LiquidityLevel;
  /** Slippage a 10,000 USDC market order would suffer, worse side, in bps. null when the book cannot be read. */
  refSlipBps: number | null;
  at: number; // ms
}

export interface PriceFeed {
  subscribe(good: Good, listener: (t: PriceTick) => void): () => void;
  getCandles(good: Good, minutes: number): Promise<Candle[]>;
  /** The last `count` candles, oldest first. urgent: someone is waiting for them. */
  getOhlc?(good: Good, timeframe: Timeframe, count: number, urgent?: boolean): Promise<Ohlc[]>;
  /** Every market that can be traded now. */
  listMarkets?(): Promise<MarketInfo[]>;
  getMaxLeverage(good: Good): Promise<number>;
  /** Funding rate per period (fraction of notional; positive = longs pay) and the period in seconds. */
  getFunding?(good: Good): Promise<{ rate: number; intervalSec: number; openInterest?: number }>;
  /** Taker fee rate as a fraction of notional, or null when it cannot be read. */
  getTakerFeeRate?(good: Good): Promise<number | null>;
  getMakerFeeRate?(good: Good): Promise<number | null>;
  /** Average fill price for a market order of `size` units, walking the public book. null when the book cannot be read. */
  estimateFill?(good: Good, side: Side, size: number): Promise<number | null>;
  /** Liquidity level, refreshed every 15 s. A level changes only after two readings in a row agree. */
  subscribeLiquidity?(good: Good, listener: (l: Liquidity) => void): () => void;
}
