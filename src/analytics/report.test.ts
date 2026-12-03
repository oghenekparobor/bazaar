import { describe, expect, it } from "vitest";
import type { EngineState, FillReceipt, Position } from "@/engine/types";
import { reportsFor } from "./report";

const ID = "3vnzQx7vA1b2C3d4E5f6G7h8J9kLmNpQrStUvWxYz1A2b3C4d5E6f7G8h9JkLmNpQrStUvWxYz1A2b3C4d5E6f7G".slice(0, 87);
const wallet = { address: "E3yZfh9n8vtmPmbQHb2FxxJmMHLjFDfWapZU9FMu8Rc2", kind: "external" as const };
const position = { good: "SOL", side: "long", leverage: 10, stopPrice: null, takeProfitPrice: null, tradeId: ID } as Position;
const fill = { good: "SOL", side: "long", fillPrice: 70, size: 0.5, exchangeFeeUsdc: 0.01, builderFeeUsdc: 0, sent: { signature: ID, tradeId: ID, kind: "open" } } as FillReceipt;
const state = (x: Partial<EngineState>) => ({ mode: "live", ready: true, position: null, lastFill: null, lastClose: null, ...x }) as EngineState;
const types = (a: EngineState | null, b: EngineState) => reportsFor(a, b, wallet, 2, null).map((r) => r.type);

describe("what the game reports", () => {
  it("an open: the fill, then the trade", () => {
    const out = reportsFor(state({}), state({ position, lastFill: fill }), wallet, 2, null);
    expect(out).toMatchObject([{ type: "fill", kind: "open", notionalUsdc: 35 }, { type: "trade", leverageAtOpen: 10, workers: 2, hadStopLoss: false }]);
  });
  it("guards once, and the ending", () => {
    const open = state({ position }), guarded = state({ position: { ...position, stopPrice: 60 } });
    expect(reportsFor(open, guarded, wallet, 2, null)).toMatchObject([{ hadStopLoss: true }]);
    expect(types(guarded, guarded)).toEqual([]);
    expect(reportsFor(guarded, state({ lastClose: { reason: "bell" } as EngineState["lastClose"] }), wallet, 2, null)).toMatchObject([{ ending: "takeProfit", hadStopLoss: true }]);
  });
  it("nothing in Paper, on page load, or for trades opened elsewhere", () => {
    expect(types(state({ mode: "paper" }), state({ mode: "paper", position, lastFill: fill }))).toEqual([]);
    expect(types(null, state({ position }))).toEqual([]);
    expect(types(state({ ready: false }), state({ position }))).toEqual([]);
    expect(types(state({}), state({ position: { ...position, tradeId: undefined }, lastFill: { ...fill, sent: undefined } }))).toEqual([]);
  });
});
