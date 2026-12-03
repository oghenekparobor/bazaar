// The admin page's numbers. Each has one definition (SPEC-ANALYTICS.md, "What is measured"). Days are UTC; ranges include both ends.
import "server-only";
import { createHash } from "node:crypto";
import type { Db } from "./db";

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export interface Range {
  /** First moment, and the first moment after. */
  from: Date;
  to: Date;
}
const isDay = (v: string | null): v is string => !!v && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && iso(Date.parse(v)) === v;

/** from and to as UTC dates. Default: the last 30 days. null: not dates, the wrong way round, or over ten years. */
export function rangeOf(q: URLSearchParams, now = Date.now()): Range | null {
  const to = q.get("to") ?? iso(now), from = q.get("from") ?? iso(Date.parse(to) - 29 * DAY);
  if (!isDay(from) || !isDay(to)) return null;
  const r = { from: new Date(from), to: new Date(Date.parse(to) + DAY) }, span = r.to.getTime() - r.from.getTime();
  return span > 0 && span < 3660 * DAY ? r : null;
}
const last = (days: number, now: number): Range => {
  const to = Date.parse(iso(now)) + DAY;
  return { from: new Date(to - days * DAY), to: new Date(to) };
};

async function headline(db: Db, r: Range) {
  const { rows } = await db.query(
    `select count(distinct wallet)::int                            as traders,
            count(*) filter (where kind = 'open')::int             as trades,
            count(*)::int                                          as fills,
            coalesce(sum(notional_usdc), 0)::float8                as volume,
            coalesce(sum(builder_fee_usdc), 0)::float8             as fees,
            (select count(*)::int from (select min(block_time) as first from fills group by wallet) f where first >= $1 and first < $2) as new_traders
     from fills where block_time >= $1 and block_time < $2`,
    [r.from, r.to],
  );
  return rows[0];
}

export async function summary(db: Db, r: Range, now = Date.now()) {
  const [today, week, month, range] = await Promise.all([last(1, now), last(7, now), last(30, now), r].map((x) => headline(db, x)));
  return { today, week, month, range };
}

export const daily = async (db: Db, r: Range) =>
  (
    await db.query(
      `select to_char(d, 'YYYY-MM-DD') as day, coalesce(sum(notional_usdc), 0)::float8 as volume, count(distinct wallet)::int as traders
       from generate_series($1::timestamptz at time zone 'utc', ($2::timestamptz at time zone 'utc') - interval '1 day', interval '1 day') d
       left join fills on block_time >= d at time zone 'utc' and block_time < (d + interval '1 day') at time zone 'utc'
       group by d order by d`,
      [r.from, r.to],
    )
  ).rows;

export async function breakdown(db: Db, r: Range) {
  const by = async (column: "good" | "side" | "wallet_kind" | "fill_type") =>
    (await db.query(`select ${column} as name, sum(notional_usdc)::float8 as volume, count(*) filter (where kind = 'open')::int as trades, count(*)::int as fills from fills where block_time >= $1 and block_time < $2 group by 1 order by 2 desc`, [r.from, r.to])).rows;
  const [good, side, walletKind, fillType] = await Promise.all([by("good"), by("side"), by("wallet_kind"), by("fill_type")]);
  return { good, side, walletKind, fillType };
}

/** Shares of trades, beside the same span before it. */
export async function health(db: Db, r: Range) {
  const one = async (x: Range) =>
    (
      await db.query(
        `select e.*, h.* from
           (select count(*)::int as ended,
                   (count(*) filter (where had_stop_loss))::float8 / nullif(count(*), 0)         as stop_loss,
                   (count(*) filter (where ending = 'liquidated'))::float8 / nullif(count(*), 0) as burned_down
            from trades where ended_at >= $1 and ended_at < $2) e,
           (select count(leverage_at_open)::int as opened,
                   (count(*) filter (where leverage_at_open > 10))::float8 / nullif(count(leverage_at_open), 0) as high_leverage
            from trades where opened_at >= $1 and opened_at < $2) h`,
        [x.from, x.to],
      )
    ).rows[0];
  const [now, before] = await Promise.all([one(r), one({ from: new Date(2 * r.from.getTime() - r.to.getTime()), to: r.from })]);
  return { now, before };
}

const SORTS: Record<string, string> = { volume: "volume", trades: "trades", burned: "burned", first: "first", last: "last" };
export const PAGE = 50;
export async function traders(db: Db, r: Range, q: URLSearchParams) {
  const sort = SORTS[q.get("sort") ?? ""] ?? "volume", offset = Math.min(1e6, Math.max(0, Math.floor(Number(q.get("offset"))) || 0));
  const { rows } = await db.query<{ wallet: string }>(
    `select f.wallet, sum(notional_usdc)::float8 as volume, count(*) filter (where kind = 'open')::int as trades,
            (select count(*)::int from trades t where t.wallet = f.wallet and t.ending = 'liquidated' and t.ended_at >= $1 and t.ended_at < $2) as burned,
            (select min(block_time) from fills x where x.wallet = f.wallet) as first, (select max(block_time) from fills x where x.wallet = f.wallet) as last
     from fills f where block_time >= $1 and block_time < $2 group by f.wallet order by ${sort} desc, f.wallet limit ${PAGE + 1} offset $3`,
    [r.from, r.to, offset],
  );
  // The code Mixpanel knows this player by (src/analytics/product.ts makes the same one).
  return { rows: rows.slice(0, PAGE).map((t) => ({ ...t, code: createHash("sha256").update(`bazaar:${t.wallet}`).digest("hex").slice(0, 32) })), more: rows.length > PAGE };
}

/** Each payment beside what the log expected for the same days, then months with fees and no payment yet. */
export async function receipts(db: Db) {
  const paid = await db.query(
    `select to_char(period_start, 'YYYY-MM-DD') as "from", to_char(period_end, 'YYYY-MM-DD') as "to", received_usdc::float8 as received, note, period_end < (now() at time zone 'utc')::date as closed,
            (select coalesce(sum(builder_fee_usdc), 0)::float8 from fills where block_time >= period_start::timestamp at time zone 'utc' and block_time < (period_end + 1)::timestamp at time zone 'utc') as expected
     from fee_receipts order by period_start desc, id desc limit 100`,
  );
  const months = await db.query(
    `select to_char(m, 'YYYY-MM-DD') as "from", to_char(m + interval '1 month - 1 day', 'YYYY-MM-DD') as "to", expected
     from (select date_trunc('month', block_time at time zone 'utc') as m, sum(builder_fee_usdc)::float8 as expected from fills group by 1) x
     where not exists (select 1 from fee_receipts r where r.period_start < m + interval '1 month' and r.period_end >= m) and expected > 0 order by m desc`,
  );
  return { paid: paid.rows, waiting: months.rows };
}

export async function addReceipt(db: Db, body: unknown, wallet: string): Promise<boolean> {
  const b = (body ?? {}) as Record<string, unknown>, from = String(b.from), to = String(b.to), usdc = b.received;
  if (!isDay(from) || !isDay(to) || from > to || typeof usdc !== "number" || !(usdc >= 0 && usdc < 1e9)) return false;
  await db.query("insert into fee_receipts (period_start, period_end, received_usdc, note, entered_by) values ($1, $2, $3, $4, $5)", [from, to, usdc, typeof b.note === "string" ? b.note.slice(0, 200) || null : null, wallet]);
  return true;
}

export const quality = async (db: Db, r: Range) =>
  (
    await db.query(
      `select (coalesce(sum(notional_usdc) filter (where check_level = 'signature'), 0) / nullif(sum(notional_usdc), 0))::float8 as unmatched,
              ((count(distinct trade_id) filter (where routed))::float8 / nullif(count(distinct trade_id), 0)) as routed,
              (select max(last_synced_at) from wallet_sync) as last_run
       from fills where block_time >= $1 and block_time < $2`,
      [r.from, r.to],
    )
  ).rows[0];

const cell = (v: unknown) => {
  const s = v == null ? "" : v instanceof Date ? v.toISOString() : String(v);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
export async function csv(db: Db, table: string | null, r: Range): Promise<string | null> {
  if (table !== "fills" && table !== "trades") return null;
  const time = table === "fills" ? "block_time" : "opened_at";
  const { rows } = await db.query(`select * from ${table} where ${time} >= $1 and ${time} < $2 order by ${time}`, [r.from, r.to]);
  return rows.length ? [Object.keys(rows[0]).join(","), ...rows.map((x) => Object.values(x).map(cell).join(","))].join("\n") + "\n" : "";
}
