// Stop loss and bell checks shared by both engines (SPEC.md "Stop loss and bell presets").

import type { Position } from "./types";

const fmt = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** Stop loss below and bell above the mark for a long (mirrored for a short). Shared by both engines. */
export function checkGuards(p: Position, stop: number | null, takeProfit: number | null, check: (cond: boolean, message: string) => void) {
  if (stop != null && stop !== p.stopPrice) {
    check(stop > 0, "Pick a stop-loss price above zero.");
    const ok = p.side === "long" ? stop < p.markPrice : stop > p.markPrice;
    check(ok, `The stop loss must be ${p.side === "long" ? "below" : "above"} the current price (${fmt(p.markPrice)}).`);
  }
  if (takeProfit != null && takeProfit !== p.takeProfitPrice) {
    check(takeProfit > 0, "Pick a bell price above zero.");
    const ok = p.side === "long" ? takeProfit > p.markPrice : takeProfit < p.markPrice;
    check(ok, `The bell must be ${p.side === "long" ? "above" : "below"} the current price (${fmt(p.markPrice)}).`);
  }
}
