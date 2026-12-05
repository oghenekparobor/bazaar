// The nightly check (SPEC-ANALYTICS.md): reads Phoenix's public history for wallets Bazaar knows, confirms amounts, and adds the fills
// no browser could report: stop losses, take profits and liquidations.
// Ownership: a trade is Bazaar's only when its opening fill was reported by the game and verified on chain.
import "server-only";
import { BUILDER, builderPartOf } from "@/engine/builder";
import { PAPER_TAKER_FEE } from "@/engine/math";
import { FARM_ACCOUNT, SHARED_ACCOUNT } from "@/engine/phoenixMapping";
import type { Good, Side } from "@/engine/types";
import type { WalletKind } from "@/wallet/types";
import type { Db } from "./db";
import { phoenix } from "./reads";

/** One row of Phoenix's trades_v2. Despite their names, the lots fields are in units of the good. */
export interface PhoenixFill {
  marketSymbol: string;
  subaccountIndex: number;
  signature: string;
  timestamp: string;
  slot: number;
  slotIndex: number;
  eventIndex: number;
  instructionType: string;
  tradeType: string;
  baseLotsBefore: string;
  baseLotsAfter: string;
  baseLotsDelta: string;
  price: string;
  fees: string;
}
/** A closed position: Phoenix's word on how it ended. */
export interface PhoenixClose {
  marketSymbol: string;
  closedAt: string;
  closeReason: string | null;
  closeKey: { slot: number; slotIndex: number } | null;
}
export interface Known {
  signature: string;
  kind: string;
  check_level: string;
  block_time: Date;
  wallet_kind: WalletKind;
  notional: number;
}

type FillType = "market" | "limit" | "stopLoss" | "takeProfit" | "liquidation" | "exchange";
export interface Found {
  signature: string;
  at: Date;
  good: Good;
  side: Side;
  kind: "open" | "increase" | "partClose" | "close";
  fillType: FillType;
  price: number;
  size: number;
  notional: number;
  exchangeFee: number;
  builderFee: number;
  tradeId: string;
  walletKind: WalletKind;
}

/** The accounts Bazaar trades on. Each holds its own trade, even in the same market. */
const ACCOUNTS = [SHARED_ACCOUNT, ...Object.values(FARM_ACCOUNT)];

const spot = (market: string, k: { slot: number; slotIndex: number }) => `${market}-${k.slot}-${k.slotIndex}`;
const triggered = (f: PhoenixFill) => /conditional/i.test(f.instructionType);
const forced = (f: PhoenixFill) => /liquidat|adl|settle/i.test(`${f.instructionType} ${f.tradeType}`);
/** Only these need Phoenix's reason for the close. */
const unclear = (f: PhoenixFill) => triggered(f) || forced(f);

const REASON: Record<string, FillType> = { stopLoss: "stopLoss", takeProfit: "takeProfit", liquidated: "liquidation", adl: "exchange", marketSettled: "exchange" };
function typeOf(f: PhoenixFill, reasons: Map<string, string | null>): FillType {
  const known = REASON[reasons.get(spot(f.marketSymbol, f)) ?? ""];
  if (known && unclear(f)) return known;
  if (/liquidat/i.test(`${f.instructionType} ${f.tradeType}`)) return "liquidation";
  if (forced(f)) return "exchange";
  if (triggered(f)) return "stopLoss";
  return f.tradeType === "limit" ? "limit" : "market";
}

/** Walks the history from oldest to newest and picks out the fills of Bazaar's trades. */
export function bazaarFills(rows: readonly PhoenixFill[], closes: readonly PhoenixClose[], known: readonly Known[]): Found[] {
  const mine = new Map(known.map((k) => [k.signature, k]));
  const reasons = new Map(closes.flatMap((c) => (c.closeKey ? [[spot(c.marketSymbol, c.closeKey), c.closeReason] as const] : [])));
  const sorted = rows
    .filter((r) => ACCOUNTS.includes(r.subaccountIndex))
    .sort((a, b) => a.slot - b.slot || a.slotIndex - b.slotIndex || a.eventIndex - b.eventIndex);
  // One order can fill at several prices: one row per transaction and market.
  const groups = new Map<string, PhoenixFill[]>();
  for (const r of sorted) {
    const key = `${r.signature} ${r.marketSymbol} ${r.subaccountIndex}`;
    const g = groups.get(key);
    if (g) g.push(r);
    else groups.set(key, [r]);
  }
  const open = new Map<string, { id: string; side: Side; walletKind: WalletKind }>(), out: Found[] = [];
  for (const g of groups.values()) {
    const first = g[0], last = g[g.length - 1], market = first.marketSymbol, at = `${market} ${first.subaccountIndex}`;
    const before = Number(first.baseLotsBefore), after = Number(last.baseLotsAfter), report = mine.get(first.signature);
    if (before === 0) {
      open.delete(at);
      if (after !== 0 && report) open.set(at, { id: first.signature, side: after > 0 ? "long" : "short", walletKind: report.wallet_kind });
    }
    const trade = open.get(at);
    if (!trade) continue;
    const ended = after === 0 || (before !== 0 && before > 0 !== after > 0);
    const sum = (f: (r: PhoenixFill) => number) => g.reduce((n, r) => n + f(r), 0);
    const all = sum((r) => Math.abs(Number(r.baseLotsDelta))), gross = sum((r) => Math.abs(Number(r.baseLotsDelta)) * Number(r.price)), price = gross / all;
    const size = ended ? Math.abs(before) : all, share = size / all; // an order past zero opens a new trade, which is not Bazaar's
    const notional = size * price, fees = sum((r) => Number(r.fees)) * share, fillType = typeOf(last, reasons);
    // Phoenix puts the builder fee inside its own fee only on a triggered close.
    const inFee = triggered(last) && BUILDER.enabled && BUILDER.authority ? builderPartOf(fees, notional, BUILDER.feeRate, PAPER_TAKER_FEE) : 0;
    out.push({
      signature: first.signature,
      at: new Date(first.timestamp),
      good: market as Good,
      side: trade.side,
      kind: before === 0 ? "open" : ended ? "close" : Math.abs(after) > Math.abs(before) ? "increase" : "partClose",
      fillType,
      price,
      size,
      notional,
      exchangeFee: fees - inFee,
      builderFee: inFee,
      tradeId: trade.id,
      walletKind: trade.walletKind,
    });
    if (ended) open.delete(at);
  }
  return out;
}

const ENDING: Record<FillType, string> = { market: "packedUp", limit: "packedUp", stopLoss: "stopLoss", takeProfit: "takeProfit", liquidation: "liquidated", exchange: "exchange" };
/** Phoenix lists a fill a few seconds after the chain: a newer report is left for the next night. */
const SETTLED_MS = 3_600_000;

/** Saves what the history showed. Run inside one database transaction. */
export async function saveWallet(db: Db, wallet: string, found: readonly Found[], known: readonly Known[], complete: boolean, now: number) {
  const old = new Map(known.map((k) => [k.signature, k]));
  for (const f of found) {
    const was = old.get(f.signature);
    if (was?.check_level === "signature" && Math.abs(was.notional - f.notional) > 0.01 + f.notional * 0.005) console.warn(`Reconcile: ${f.signature} was reported as ${was.notional} USDC, Phoenix has ${f.notional.toFixed(6)}`);
    await db.query(
      `insert into fills (signature, block_time, wallet, wallet_kind, good, side, kind, fill_type, price, size, notional_usdc, exchange_fee_usdc, builder_fee_usdc, trade_id, check_level, source)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'amounts', 'nightly')
       on conflict (signature, wallet) do update set
         good = excluded.good, side = excluded.side, kind = excluded.kind, fill_type = excluded.fill_type, price = excluded.price, size = excluded.size,
         notional_usdc = excluded.notional_usdc, exchange_fee_usdc = excluded.exchange_fee_usdc, trade_id = excluded.trade_id, check_level = 'amounts',
         -- Phoenix's history does not show the builder fee on a market fill: the reported one stays, at the confirmed size.
         builder_fee_usdc = case when excluded.builder_fee_usdc > 0 or fills.notional_usdc = 0 then excluded.builder_fee_usdc
                                 else fills.builder_fee_usdc * excluded.notional_usdc / fills.notional_usdc end`,
      [f.signature, f.at, wallet, f.walletKind, f.good, f.side, f.kind, f.fillType, f.price, f.size, f.notional, f.exchangeFee, f.builderFee, f.tradeId],
    );
    if (f.kind === "open")
      await db.query(
        `insert into trades (trade_id, wallet, wallet_kind, good, side, opened_at) values ($1, $2, $3, $4, $5, $6)
         on conflict (trade_id) do update set good = excluded.good, side = excluded.side, opened_at = excluded.opened_at`,
        [f.tradeId, wallet, f.walletKind, f.good, f.side, f.at],
      );
    if (f.kind === "close")
      await db.query(
        `update trades set ended_at = $2, ending = $3, ending_confirmed = true, updated_at = now(),
           had_stop_loss = had_stop_loss or $3 = 'stopLoss', had_take_profit = had_take_profit or $3 = 'takeProfit' where trade_id = $1`,
        [f.tradeId, f.at, ENDING[f.fillType]],
      );
  }
  // Reported, signed and sent to Phoenix, but not a fill of a Bazaar trade there (a deposit, or a trade opened elsewhere): it is not volume.
  if (complete) {
    const seen = new Set(found.map((f) => f.signature));
    for (const k of known) {
      if (k.check_level !== "signature" || seen.has(k.signature) || now - k.block_time.getTime() < SETTLED_MS) continue;
      console.warn(`Reconcile: removed ${k.signature} (${k.kind}, ${k.notional} USDC, ${wallet}): not a fill of a Bazaar trade in Phoenix's history`);
      await db.query("delete from fills where signature = $1 and wallet = $2", [k.signature, wallet]);
      await db.query("delete from trades where trade_id = $1 and wallet = $2", [k.signature, wallet]);
    }
  }
  await db.query("update wallet_sync set last_synced_at = $2 where wallet = $1", [wallet, new Date(now)]);
}

export const walletsToCheck = async (db: Db, now: number) =>
  (
    await db.query<{ wallet: string }>(
      `select wallet from wallet_sync w
       where exists (select 1 from fills f where f.wallet = w.wallet and f.block_time > $1)
          or exists (select 1 from trades t where t.wallet = w.wallet and not t.ending_confirmed)
       order by last_synced_at nulls first limit 200`,
      [new Date(now - 14 * 86_400_000)],
    )
  ).rows.map((r) => r.wallet);

export const knownFills = async (db: Db, wallet: string) =>
  (await db.query<Known>("select signature, kind, check_level, block_time, wallet_kind, notional_usdc::float8 as notional from fills where wallet = $1", [wallet])).rows;

/** The oldest moment that still needs checking: the start of every unfinished trade, and every unconfirmed fill. null: nothing to check. */
export const checkFrom = async (db: Db, wallet: string) =>
  (
    await db.query<{ since: Date | null }>(
      `select min(at) as since from (
         select opened_at as at from trades where wallet = $1 and not ending_confirmed
         union all select block_time from fills where wallet = $1 and check_level = 'signature'
         union all select t.opened_at from trades t join fills f on f.trade_id = t.trade_id where f.wallet = $1 and f.check_level = 'signature') x`,
      [wallet],
    )
  ).rows[0].since;

interface Page<T> {
  data: T[];
  nextCursor?: string | null;
  hasMore?: boolean;
}
/** Newest first, back to `since`. complete: false when there was too much to read. */
async function pagesBack<T>(path: string, query: string, time: (r: T) => string, since: Date, pages: number) {
  const rows: T[] = [];
  let cursor: string | null | undefined;
  for (let i = 0; i < pages; i++) {
    const p = await phoenix<Page<T>>(`${path}?${query}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    rows.push(...p.data);
    cursor = p.hasMore ? p.nextCursor : null;
    if (!cursor || !p.data.length || Date.parse(time(p.data[p.data.length - 1])) < since.getTime()) return { rows, complete: true };
  }
  return { rows, complete: false };
}

export async function readHistory(wallet: string, since: Date) {
  const fills = await pagesBack<PhoenixFill>(`/v1/users/${wallet}/trades_v2`, "trader_pda_index=0&limit=1000", (r) => r.timestamp, since, 5);
  const closes = fills.rows.some(unclear) ? (await pagesBack<PhoenixClose>(`/v1/users/${wallet}/positions`, "traderPdaIndex=0&status=closed&limit=50", (r) => r.closedAt, since, 10)).rows : [];
  return { ...fills, closes };
}
