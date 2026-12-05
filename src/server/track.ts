// A report from the browser: checked against Solana, saved once (SPEC-ANALYTICS.md, "Tracking function"). It trusts the chain, not the request.
import "server-only";
import { flight, type Authority } from "@ellipsis-labs/rise";
import { address, getBase58Encoder } from "@solana/kit";
import type { FillReport, TrackRequest, TradeReport } from "@/analytics/types";
import { BUILDER, MAX_BUILDER_BPS } from "@/engine/builder";
import type { Db } from "./db";
import { PHOENIX_PROGRAM } from "./reads";

const MAX_AGE_MS = 7 * 86_400_000;

const base58 = getBase58Encoder();
/** The bytes of a base58 text, or null when it is not `length` bytes of base58. */
export function decode58(v: unknown, length: number): Uint8Array | null {
  if (typeof v !== "string" || v.length < length || v.length > length * 1.5) return null;
  try {
    const b = new Uint8Array(base58.encode(v));
    return b.length === length ? b : null;
  } catch {
    return null;
  }
}

const one = (v: unknown, ...of: unknown[]) => of.includes(v);
const within = (v: unknown, min: number, max: number) => typeof v === "number" && v >= min && v <= max;
const maybe = (v: unknown, ok: boolean) => v === undefined || ok;

/** A well-formed report, or null. */
export function parseReport(x: unknown): TrackRequest | null {
  if (!x || typeof x !== "object") return null;
  const r = x as Record<string, unknown>;
  if (!decode58(r.wallet, 32) || !decode58(r.tradeId, 64) || !one(r.walletKind, "external", "privy") || !(typeof r.good === "string" && /^[A-Za-z0-9._-]{1,16}$/.test(r.good)) || !one(r.side, "long", "short")) return null;
  if (r.type === "fill") {
    if (!decode58(r.signature, 64) || !one(r.kind, "open", "increase", "partClose", "close") || !one(r.fillType, "market", "limit")) return null;
    if (!within(r.price, 1e-8, 1e7) || !within(r.size, 1e-9, 1e13) || !within(r.notionalUsdc, 0, 1e8)) return null;
    const f = r as unknown as FillReport;
    if (Math.abs(f.price * f.size - f.notionalUsdc) > 0.01 + f.notionalUsdc * 0.01) return null;
    if (!within(f.exchangeFeeUsdc, 0, 0.01 + f.notionalUsdc * 0.01) || !within(f.builderFeeUsdc, 0, 0.01 + f.notionalUsdc * 0.01)) return null;
    return f.kind !== "open" || f.tradeId === f.signature ? f : null;
  }
  if (r.type !== "trade") return null;
  const ok =
    maybe(r.leverageAtOpen, within(r.leverageAtOpen, 0, 1000)) &&
    maybe(r.workers, one(r.workers, 1, 2, 3)) &&
    maybe(r.hadStopLoss, typeof r.hadStopLoss === "boolean") &&
    maybe(r.hadTakeProfit, typeof r.hadTakeProfit === "boolean") &&
    (r.copiedFrom == null || !!decode58(r.copiedFrom, 32)) &&
    maybe(r.ending, one(r.ending, "packedUp", "takeProfit", "stopLoss", "liquidated"));
  return ok ? (r as unknown as TradeReport) : null;
}

/** Solana's getTransaction answer (json encoding), only the parts read here. */
export interface ChainTx {
  blockTime: number | null;
  meta: { err: unknown; loadedAddresses?: { writable: string[]; readonly: string[] }; innerInstructions?: { instructions: { programIdIndex: number }[] }[] | null } | null;
  transaction: { message: { accountKeys: string[]; header: { numRequiredSignatures: number }; instructions: { programIdIndex: number }[] } };
}

/** The account every order sent through Bazaar's builder route carries. null: no builder is set up. */
export const builderAccount = async () => (BUILDER.authority ? String(await flight.getFlightBuilderStateAddress(address(BUILDER.authority) as Authority)) : null);

/** Why this transaction does not back the report, or its time and whether it went through Bazaar's builder route. */
export function checkTx(tx: ChainTx | null, wallet: string, now: number, builder: string | null): { problem: string } | { at: Date; routed: boolean } {
  if (!tx?.meta || !tx.blockTime) return { problem: "not found" };
  if (tx.meta.err) return { problem: "failed on chain" };
  const { accountKeys, header, instructions } = tx.transaction.message;
  if (!accountKeys.slice(0, header.numRequiredSignatures).includes(wallet)) return { problem: "not signed by this wallet" };
  const keys = [...accountKeys, ...(tx.meta.loadedAddresses?.writable ?? []), ...(tx.meta.loadedAddresses?.readonly ?? [])];
  const called = new Set([...instructions, ...(tx.meta.innerInstructions ?? []).flatMap((i) => i.instructions)].map((i) => keys[i.programIdIndex]));
  if (!called.has(PHOENIX_PROGRAM)) return { problem: "not a Phoenix transaction" };
  if (now - tx.blockTime * 1000 > MAX_AGE_MS) return { problem: "too old" };
  return { at: new Date(tx.blockTime * 1000), routed: !!builder && keys.includes(builder) };
}

export const isSaved = async (db: Db, r: FillReport) => !!(await db.query("select 1 from fills where signature = $1 and wallet = $2", [r.signature, r.wallet])).rows.length;

/** One statement, so a fill is never saved without its trade and its wallet. */
export async function saveFill(db: Db, r: FillReport, tx: { at: Date; routed: boolean }) {
  const fee = tx.routed ? Math.min(r.builderFeeUsdc, (r.notionalUsdc * MAX_BUILDER_BPS) / 10_000) : 0;
  await db.query(
    `with w as (insert into wallet_sync (wallet) values ($3) on conflict do nothing),
          t as (insert into trades (trade_id, wallet, wallet_kind, good, side, opened_at)
                select $1::text, $3::text, $4::text, $5::text, $6::text, $2::timestamptz where $7::text = 'open' on conflict do nothing)
     insert into fills (signature, block_time, wallet, wallet_kind, good, side, kind, fill_type, price, size, notional_usdc, exchange_fee_usdc, builder_fee_usdc, trade_id, check_level, source, routed)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'signature', 'browser', $15) on conflict do nothing`,
    [r.signature, tx.at, r.wallet, r.walletKind, r.good, r.side, r.kind, r.fillType, r.price, r.size, r.notionalUsdc, r.exchangeFeeUsdc, fee, r.tradeId, tx.routed],
  );
}

/** Adds what the browser knows about a saved trade. Fields only move forward. False when there is no such trade. */
export async function saveTrade(db: Db, r: TradeReport): Promise<boolean> {
  const { rows } = await db.query(
    `update trades set
       leverage_at_open = coalesce(leverage_at_open, $3::numeric),
       workers          = coalesce(workers, $4::smallint),
       had_stop_loss    = had_stop_loss or $5::boolean,
       had_take_profit  = had_take_profit or $6::boolean,
       copied_from      = coalesce(copied_from, $7::text),
       ended_at         = case when $8::text is null then ended_at else coalesce(ended_at, now()) end,
       ending           = coalesce(ending, $8::text),
       updated_at       = now()
     where trade_id = $1 and wallet = $2 returning trade_id`,
    [r.tradeId, r.wallet, r.leverageAtOpen ?? null, r.workers ?? null, !!r.hadStopLoss, !!r.hadTakeProfit, r.copiedFrom ?? null, r.ending ?? null],
  );
  return rows.length > 0;
}
