// Changing the size of an open position (SPEC-EXPANSION.md "Extra crew", "Send part home"). Pure maths, shared by both engines and the panel.

import { liqFromMargin, marginOf, pnl } from "./math";
import type { PartClose, Position } from "./types";

export const ADD_STEPS = [0.25, 0.5, 1] as const;
export const PART_STEPS = [0.25, 0.5, 0.75] as const;

const r6 = (x: number) => Math.round(x * 1e6) / 1e6 + 0;

/** `fee` is everything charged on the fill; `builder` is the builder part of it. Size added at `fill`: the entry becomes the weighted average, the margin stays, so liquidation comes closer. */
export function grown(p: Position, addSize: number, fill: number, fee: number, builder = 0): Position {
  const size = p.size + addSize, entryPrice = (p.size * p.entryPrice + addSize * fill) / size, feesPaid = r6(p.feesPaid + fee);
  return {
    ...p,
    size,
    entryPrice,
    feesPaid,
    builderFeesPaid: r6((p.builderFeesPaid ?? 0) + builder),
    leverage: Math.round(((size * entryPrice) / (p.collateralUsdc + p.addedMarginUsdc)) * 100) / 100,
    liqPrice: liqFromMargin(p.side, entryPrice, size, marginOf(p.collateralUsdc, p.addedMarginUsdc, feesPaid, p.fundingPaid)),
  };
}

/** A share closed at `fill`: that share of the margin, its costs so far and its result leave. Entry and liquidation stay. */
export function shrunk(p: Position, share: number, fill: number, fee: number, at: number, builder = 0): { position: Position; part: PartClose } {
  const keep = 1 - share, size = p.size * share;
  const stakeUsdc = r6((p.collateralUsdc + p.addedMarginUsdc) * share), realizedPnl = r6(pnl(p.side, size, p.entryPrice, fill));
  const feesPaid = r6(p.feesPaid * share + fee), fundingPaid = r6(p.fundingPaid * share);
  const part: PartClose = { share, size, stakeUsdc, realizedPnl, feesPaid, builderFeesPaid: r6((p.builderFeesPaid ?? 0) * share + builder), fundingPaid, backUsdc: Math.max(0, r6(stakeUsdc + realizedPnl - feesPaid - fundingPaid)), at };
  return {
    part,
    position: {
      ...p,
      size: p.size * keep,
      collateralUsdc: r6(p.collateralUsdc * keep),
      addedMarginUsdc: r6(p.addedMarginUsdc * keep),
      feesPaid: r6(p.feesPaid * keep),
      builderFeesPaid: r6((p.builderFeesPaid ?? 0) * keep),
      fundingPaid: r6(p.fundingPaid * keep),
      partsClosed: [...(p.partsClosed ?? []), part],
    },
  };
}

/** Everything the closed parts brought, for the final summary. */
export const sumParts = (parts: readonly PartClose[] = []) =>
  parts.reduce(
    (t, x) => ({ stake: r6(t.stake + x.stakeUsdc), pnl: r6(t.pnl + x.realizedPnl), fees: r6(t.fees + x.feesPaid), builder: r6(t.builder + (x.builderFeesPaid ?? 0)), funding: r6(t.funding + x.fundingPaid), back: r6(t.back + x.backUsdc) }),
    { stake: 0, pnl: 0, fees: 0, builder: 0, funding: 0, back: 0 },
  );
