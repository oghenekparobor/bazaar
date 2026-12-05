// Real headlines about the markets behind players' farms (SPEC-UPDATE-2.md, N4 to N8). Providers are asked here only, and every player reads the saved copy.
import "server-only";
import { assetClassOf, type ListedMarket } from "@/engine/markets";
import type { AssetClass } from "@/engine/types";
import type { Headline } from "@/game/news";
import type { Db } from "./db";
import { phoenix } from "./reads";

/** Off until Finnhub and Alpaca allow it in writing. */
export const headlinesOn = () => process.env.NEWS_HEADLINES_ENABLED === "true";
const ttlMinutes = () => Number(process.env.NEWS_TTL_MINUTES) || 1;
/** Calls a minute for all players together, under each free plan (Finnhub 60, Alpaca 200). */
const BUDGET: Record<string, number> = { finnhub: 50, alpaca: 150 };
const DAY = 86_400_000, KEEP = 20;

interface Item {
  id: string;
  symbol: string;
  headline: string;
  summary: string | null;
  url: string;
  source: string;
  at: number;
}

const ask = async <T>(url: string, headers: Record<string, string>): Promise<T> => {
  const res = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
};
const finnhub = <T>(path: string) => {
  const key = process.env.FINNHUB_API_KEY;
  if (!key) throw new Error("no key");
  return ask<T>(`https://finnhub.io/api/v1/${path}`, { "X-Finnhub-Token": key });
};

const CODES: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " " };
/** Plain text: providers send HTML codes, and sometimes tags. */
const plain = (s: unknown) =>
  String(s ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x?[\da-f]+|[a-z]+);/gi, (all, c: string) => {
      if (c[0] !== "#") return CODES[c.toLowerCase()] ?? all;
      const n = /^#x/i.test(c) ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
    })
    .replace(/\s+/g, " ")
    .trim();

/** Newest first, without repeats, and only what can be shown safely. */
export function tidy(items: Item[]): Item[] {
  const seen = new Set<string>();
  return items
    .map((i) => {
      const headline = plain(i.headline), text = plain(i.summary);
      return { ...i, headline, summary: !text || text === headline ? null : text.length > 160 ? `${text.slice(0, 159).trimEnd()}…` : text, source: plain(i.source).slice(0, 60) };
    })
    .filter((i) => i.headline && i.headline.length <= 300 && i.source && /^https:\/\/\S+$/.test(i.url) && Number.isFinite(i.at))
    .sort((a, b) => b.at - a.at)
    .filter((i) => {
      const keys = [`${i.symbol} ${i.url}`, `${i.symbol} ${i.headline.toLowerCase()}`];
      if (keys.some((k) => seen.has(k))) return false;
      keys.forEach((k) => seen.add(k));
      return true;
    });
}

interface FinnhubRow {
  id: number;
  headline: string;
  summary: string;
  url: string;
  source: string;
  datetime: number;
}
const fromFinnhub = (r: FinnhubRow, symbol: string): Item => ({ id: String(r.id), symbol, headline: r.headline, summary: r.summary, url: r.url, source: r.source, at: r.datetime * 1000 });

/** Names a story may use for a company, where Phoenix's own name is a common word or not what reporters write. */
const ALIASES: Record<string, string[]> = {
  MSTR: ["MicroStrategy", "Strategy Inc", "Michael Saylor"], OPEN: ["Opendoor"], NET: ["Cloudflare"], ARM: ["Arm Holdings"], GOOGL: ["Google", "Alphabet"], NVDA: ["Nvidia"],
  TSM: ["TSMC", "Taiwan Semiconductor"], LLY: ["Eli Lilly", "Lilly"], TXN: ["Texas Instruments"], AMAT: ["Applied Materials"], PANW: ["Palo Alto Networks"], IBM: ["IBM"],
  SPY: ["S&P 500"], QQQ: ["Nasdaq 100", "Nasdaq-100"], SKHY: ["SK hynix"], SPCX: ["SpaceX"], META: ["Meta Platforms", "Facebook"], CRCL: ["Circle"],
};
/** Words that start many company names and say nothing on their own. */
const VAGUE = new Set(["strategy", "open", "texas", "international", "applied", "palo", "west", "general", "american", "united", "advanced", "first", "global", "national"]);
const SUFFIX = /\b(inc|incorporated|corp|corporation|co|company|holdings?|group|ltd|limited|plc|pbc|technologies|and)\b\.?/gi;

/** The names a story about this company would use: Phoenix's name without "Inc" and the like, its first word when that is telling, and known aliases. */
export function namesOf(symbol: string, name?: string | null): string[] {
  const out = [...(ALIASES[symbol] ?? [])];
  const clean = (name ?? "").replace(/[,.]/g, " ").replace(SUFFIX, " ").replace(/\s+/g, " ").trim();
  if (clean && clean !== symbol && !VAGUE.has(clean.toLowerCase())) out.push(clean);
  const first = clean.split(" ")[0];
  if (clean.includes(" ") && first.length >= 4 && !VAGUE.has(first.toLowerCase())) out.push(first);
  return out;
}
const word = (n: string) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The story names the company: by a name, any case, or by its ticker in capitals. */
export const mentions = (text: string, symbol: string, names: readonly string[]) =>
  new RegExp(`(^|[^A-Za-z0-9])\\$?${word(symbol)}($|[^A-Za-z0-9])`).test(text) ||
  names.some((n) => new RegExp(`(^|[^A-Za-z0-9])${word(n)}($|[^A-Za-z0-9])`, "i").test(text));

async function company(symbol: string, now: number, name?: string | null) {
  const day = (t: number) => new Date(t).toISOString().slice(0, 10), names = namesOf(symbol, name);
  const rows = await finnhub<FinnhubRow[]>(`company-news?${new URLSearchParams({ symbol, from: day(now - DAY), to: day(now) })}`);
  // Finnhub tags loosely: keep a story only when its headline or summary names the company.
  return tidy(rows.map((r) => fromFinnhub(r, symbol)).filter((i) => mentions(`${plain(i.headline)} ${plain(i.summary)}`, symbol, names))).slice(0, KEEP);
}

async function alpaca(symbol: string) {
  const id = process.env.ALPACA_KEY_ID, secret = process.env.ALPACA_SECRET_KEY;
  if (!id || !secret) throw new Error("no key");
  const { news } = await ask<{ news: { id: number; headline: string; summary: string; url: string; source: string; created_at: string }[] }>(
    `https://data.alpaca.markets/v1beta1/news?${new URLSearchParams({ symbols: symbol, limit: String(KEEP) })}`,
    { "APCA-API-KEY-ID": id, "APCA-API-SECRET-KEY": secret },
  );
  return tidy(news.map((r) => ({ id: String(r.id), symbol, headline: r.headline, summary: r.summary, url: r.url, source: r.source, at: Date.parse(r.created_at) })));
}

const NAMES: Record<string, string[]> = {
  BTC: ["Bitcoin"], ETH: ["Ethereum", "Ether"], SOL: ["Solana"], ZEC: ["Zcash"], XRP: ["Ripple"], DOGE: ["Dogecoin"], BNB: ["Binance Coin"], ADA: ["Cardano"], HYPE: ["Hyperliquid"], AAVE: ["Aave"], TRX: ["Tron"], LTC: ["Litecoin"],
};
/** The coins a headline names: the full name, or the ticker in capitals, as a whole word. */
export const coinsIn = (headline: string, coins: readonly string[]) =>
  coins.filter((c) => [c.replace(/^k(?=[A-Z])/, ""), ...(NAMES[c] ?? [])].some((n) => new RegExp(`(^|[^A-Za-z0-9])${n.replace(/[^A-Za-z0-9 ]/g, "\\$&")}($|[^A-Za-z0-9])`).test(headline)));

async function crypto(coins: readonly string[]) {
  const rows = await finnhub<FinnhubRow[]>("news?category=crypto");
  return tidy(rows.flatMap((r) => coinsIn(plain(r.headline), coins).map((c) => fromFinnhub(r, c))));
}

/** Only the first caller in each few minutes gets true, and nobody once the provider's minute is used up. */
async function claim(db: Db, symbol: string, provider: string) {
  const company = provider.split("_")[0];
  const { rows } = await db.query(
    `insert into news_fetch_log select $1, $2, now(), 'asking'
       where (select count(*) from news_fetch_log where provider like $4 || '%' and last_fetched_at > now() - interval '1 minute') < $5
     on conflict (symbol, provider) do update set last_fetched_at = now(), last_status = 'asking' where news_fetch_log.last_fetched_at < now() - make_interval(mins => $3::int)
     returning 1`,
    [symbol, provider, ttlMinutes(), company, BUDGET[company] ?? 50],
  );
  return rows.length > 0;
}

/** Asks one provider and saves what it has. False: it failed or had nothing. */
async function fetchInto(db: Db, symbol: string, provider: string, get: () => Promise<Item[]>): Promise<boolean> {
  let items: Item[] | null = null;
  try {
    items = await get();
  } catch (e) {
    // Over the provider's limit: quietly keep the saved copy.
    if (!(e instanceof Error && e.message === "HTTP 429")) console.error(`News ${provider} ${symbol}:`, e instanceof Error ? e.message : e);
  }
  if (items?.length) {
    const col = (f: (i: Item) => unknown) => items.map(f);
    await db.query(
      `insert into news_items (provider, provider_item_id, symbol, headline, summary, url, source_name, published_at)
       select $1, * from unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::timestamptz[]) on conflict do nothing`,
      [provider, col((i) => i.id), col((i) => i.symbol), col((i) => i.headline), col((i) => i.summary), col((i) => i.url), col((i) => i.source), col((i) => new Date(i.at).toISOString())],
    );
  }
  await db.query("update news_fetch_log set last_status = $3 where symbol = $1 and provider = $2", [symbol, provider, !items ? "error" : items.length ? "ok" : "empty"]);
  return !!items?.length;
}

/** Asks the providers about these markets, where the saved copy is old and the minute's calls allow.
 *  Claimed one by one in the order given, most recently asked first, so those go first when calls run short. Then all are fetched together. */
export async function refresh(db: Db, symbols: readonly string[], kinds: ReadonlyMap<string, AssetClass>, now = Date.now(), names: ReadonlyMap<string, string> = new Map()) {
  const coins = [...kinds].filter(([, k]) => k === "crypto").map(([s]) => s);
  const jobs: Promise<unknown>[] = [];
  let coinsAsked = false;
  for (const s of symbols) {
    const kind = kinds.get(s);
    if (kind === "crypto" && !coinsAsked) {
      coinsAsked = true; // one feed covers every coin
      if (await claim(db, "*", "finnhub_crypto")) jobs.push(fetchInto(db, "*", "finnhub_crypto", () => crypto(coins)));
    } else if ((kind === "equity" || kind === "etf") && (await claim(db, s, "finnhub_company")))
      jobs.push(fetchInto(db, s, "finnhub_company", () => company(s, now, names.get(s))).then(async (got) => void (!got && (await claim(db, s, "alpaca")) && (await fetchInto(db, s, "alpaca", () => alpaca(s))))));
  }
  await Promise.all(jobs);
}

/** The saved headlines of the last day, at most five a market. */
export async function saved(db: Db, symbols: readonly string[]): Promise<Headline[]> {
  const { rows } = await db.query<{ id: string; symbol: string; headline: string; summary: string | null; url: string; source: string; at: Date }>(
    `select id, symbol, headline, summary, url, source_name as source, published_at as at from
       (select *, row_number() over (partition by symbol order by published_at desc) n from news_items where symbol = any($1::text[]) and published_at > now() - interval '24 hours') t
     where n <= 5 order by published_at desc`,
    [symbols],
  );
  return rows.map((r) => ({ ...r, id: String(r.id), at: new Date(r.at).getTime() }));
}

const WATCH_MINUTES = 15, JOB = ["#job", "schedule"] as const;

/** A player asks: remember what they watch, then answer from the saved copy. Only when the scheduled job has stopped does the request ask the providers itself. */
export async function headlines(db: Db, symbols: readonly string[], kinds: ReadonlyMap<string, AssetClass>, now = Date.now(), names?: ReadonlyMap<string, string>): Promise<Headline[]> {
  await db.query(
    `insert into news_watch select s, now() from unnest($1::text[]) s
     on conflict (symbol) do update set last_asked_at = now()`,
    [symbols],
  );
  const { rows } = await db.query("select 1 from news_fetch_log where symbol = $1 and provider = $2 and last_fetched_at > now() - interval '3 minutes'", [...JOB]);
  if (!rows.length) await refresh(db, symbols, kinds, now, names);
  return saved(db, symbols);
}

/** The scheduled job: every market a player watched in the last quarter hour, for everyone at once. */
export async function refreshWatched(db: Db, kinds: ReadonlyMap<string, AssetClass>, now = Date.now(), names?: ReadonlyMap<string, string>) {
  await db.query(`insert into news_fetch_log values ($1, $2, now(), 'ok') on conflict (symbol, provider) do update set last_fetched_at = now()`, [...JOB]);
  await db.query(`delete from news_watch where last_asked_at < now() - make_interval(mins => $1::int)`, [WATCH_MINUTES]);
  await db.query("delete from news_items where published_at < now() - interval '7 days'"); // once a run, not once a fetch
  const { rows } = await db.query<{ symbol: string }>("select symbol from news_watch order by last_asked_at desc"); // most recent first
  const symbols = rows.map((r) => r.symbol).filter((s) => kinds.has(s));
  await refresh(db, symbols, kinds, now, names);
  return symbols.length;
}

let list: { at: number; markets: Promise<{ kinds: Map<string, AssetClass>; names: Map<string, string> }> } | null = null;
/** The kind and name of every market Phoenix lists. A market it does not list is never looked up. */
function listed() {
  if (!list || Date.now() - list.at > 600_000) {
    const markets = phoenix<ListedMarket[]>("/v1/view/exchange/markets").then((all) => {
      const kinds = new Map<string, AssetClass>(), names = new Map<string, string>();
      for (const m of all) {
        const kind = assetClassOf(m);
        if (!kind) continue;
        kinds.set(m.symbol, kind);
        if (m.metadata?.name) names.set(m.symbol, m.metadata.name);
      }
      return { kinds, names };
    });
    markets.catch(() => (list = null));
    list = { at: Date.now(), markets };
  }
  return list.markets;
}
export const marketKinds = async () => (await listed()).kinds;
export const marketNames = async () => (await listed()).names;
