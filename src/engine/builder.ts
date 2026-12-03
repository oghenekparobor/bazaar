// The app's own fee (SPEC-REVENUE.md): a flat share of notional on every fill, charged by Phoenix through its builder route.

/** Published ceiling: the app never charges more than this, whatever is configured or registered. */
export const MAX_BUILDER_BPS = 5;

export interface BuilderConfig {
  enabled: boolean;
  /** Public address of the registered builder wallet. Empty: live orders go plain, with no builder fee. */
  authority: string;
  feeRate: number;
}

export const NO_BUILDER: BuilderConfig = { enabled: false, authority: "", feeRate: 0 };

const bps = Number(process.env.NEXT_PUBLIC_BUILDER_FEE_BPS || 2);
export const BUILDER: BuilderConfig = {
  enabled: process.env.NEXT_PUBLIC_BUILDER_ENABLED !== "false",
  authority: process.env.NEXT_PUBLIC_BUILDER_AUTHORITY ?? "",
  feeRate: Math.min(MAX_BUILDER_BPS, Math.max(0, Number.isFinite(bps) ? bps : 2)) / 10_000,
};

export const builderFee = (notionalUsdc: number, cfg: BuilderConfig) => (cfg.enabled ? notionalUsdc * cfg.feeRate : 0);

/**
 * Phoenix reports a stop-loss or take-profit fill's fee as exchange + builder in one number (checked on mainnet: 8.2 bps
 * for a 5 bps builder), and a market fill's as the exchange fee alone. The builder part of a reported conditional fee,
 * or 0 when the order was not routed.
 */
export const builderPartOf = (reportedFee: number, notionalUsdc: number, rate: number, takerRate: number) =>
  notionalUsdc > 0 && rate > 0 && reportedFee / notionalUsdc > takerRate + rate / 2 ? notionalUsdc * rate : 0;

/**
 * Send an order through the builder route. The route is tried as a simulation first, so a broken one never costs the
 * player a wallet approval. An order that closes or protects a position then goes plain, with no builder fee; one that
 * opens or adds stops with a message. A plain retry after sending happens only when the first order certainly failed,
 * because one that might still land would trade twice.
 */
export async function sendRouted<T>(o: {
  routed: () => Promise<T>;
  plain: T;
  protects: boolean;
  simulate: (tx: T) => Promise<void>;
  send: (tx: T, charged: boolean) => Promise<void>;
  failedForSure: (e: unknown) => boolean;
  routeDown: () => Error;
}): Promise<void> {
  let tx: T;
  try {
    tx = await o.routed();
    await o.simulate(tx);
  } catch (e) {
    console.warn("Builder route refused the order", e);
    if (o.protects) return o.send(o.plain, false);
    await o.simulate(o.plain); // throws when the order itself is the problem
    throw o.routeDown();
  }
  try {
    await o.send(tx, true);
  } catch (e) {
    if (!o.protects || !o.failedForSure(e)) throw e;
    console.warn("Builder route failed, sending the order plain", e);
    await o.send(o.plain, false);
  }
}
