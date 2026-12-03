// The trading contract from SPEC.md ("Trading interface"). Both engines implement it,
// so the game behaves the same in Paper and Live. Change it here first, then in the spec.

export type Good = "SOL" | "BTC" | "ETH";
export type Side = "long" | "short";
export type Mode = "paper" | "live";
export type CloseReason = "manual" | "gutter" | "bell" | "liquidated";

export const GOODS: readonly Good[] = ["SOL", "BTC", "ETH"];

export interface Position {
  good: Good;
  side: Side;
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
}

export interface EngineState {
  mode: Mode;
  ready: boolean; // prices flowing, wallet connected if live
  busy: string | null; // e.g. "Waiting for wallet", null when idle
  walletUsdc: number; // coins at home
  marketUsdc: number; // coins deposited and free to load
  position: Position | null;
  lastClose: { reason: CloseReason; realizedPnl: number; at: number } | null;
  error: string | null; // plain-language message for the HUD
}

export interface OpenParams {
  good: Good;
  side: Side;
  collateralUsdc: number;
  leverage: number;
}

export interface TradingEngine {
  getState(): EngineState;
  subscribe(listener: (s: EngineState) => void): () => void;
  loadCoins(usdc: number): Promise<void>; // deposit; first-time setup in live
  takeCoinsHome(usdc: number): Promise<void>; // withdraw
  open(params: OpenParams): Promise<void>;
  setGutter(price: number | null): Promise<void>;
  setBell(price: number | null): Promise<void>;
  /** Gutter and bell together, in one step (one wallet approval in Live). */
  setGuards(stop: number | null, takeProfit: number | null): Promise<void>;
  close(): Promise<void>;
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

export interface PriceFeed {
  subscribe(good: Good, listener: (t: PriceTick) => void): () => void;
  getCandles(good: Good, minutes: number): Promise<Candle[]>;
  getMaxLeverage(good: Good): Promise<number>;
}
