// What the game tells Bazaar's own log after a Live action confirms (SPEC-ANALYTICS.md, "Tracking function").
import type { Good, Side } from "@/engine/types";
import type { WalletKind } from "@/wallet/types";

export type TradeEnding = "packedUp" | "takeProfit" | "stopLoss" | "liquidated";

interface Who {
  wallet: string;
  walletKind: WalletKind;
  good: Good;
  side: Side;
  /** Signature of the fill that opened the trade. */
  tradeId: string;
}
export interface FillReport extends Who {
  type: "fill";
  signature: string;
  kind: "open" | "increase" | "partClose" | "close";
  fillType: "market" | "limit";
  price: number;
  size: number;
  notionalUsdc: number;
  exchangeFeeUsdc: number;
  builderFeeUsdc: number;
}
export interface TradeReport extends Who {
  type: "trade";
  leverageAtOpen?: number;
  workers?: 1 | 2 | 3;
  hadStopLoss?: boolean;
  hadTakeProfit?: boolean;
  copiedFrom?: string | null;
  ending?: TradeEnding;
}
export type TrackRequest = FillReport | TradeReport;
