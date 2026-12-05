// What the messenger tells the chief (SPEC-UPDATE-2.md, Part B). Every line is written here. News never touches a trade.

import type { CloseReason, FarmId, Good, MarketInfo } from "@/engine/types";
import { hoursOf } from "@/engine/markets";
import { PLACES } from "./farms";

export type NewsKind = "village" | "calendar" | "headline";
/** A publisher's words, shown exactly as written. */
export interface Headline {
  id: string;
  symbol: Good;
  headline: string;
  summary: string | null;
  url: string;
  source: string;
  at: number;
}
export interface NewsItem {
  id: string;
  kind: NewsKind;
  farm: FarmId | null;
  /** Calendar news and headlines about one market: dropped when no farm has that market any more. */
  symbol: Good | null;
  line: string;
  at: number;
  /** Too late to show after this. */
  until: number | null;
  story?: Headline;
}

const name = (id: FarmId) => PLACES[id].name.toLowerCase();
const usd = (n: number) => Math.abs(n).toFixed(2);
const signed = (n: number) => (n < 0 ? "−" : "+") + usd(n);
const SOON = 30 * 60_000, DAY = 86_400_000;

export const storyNews = (farm: FarmId, h: Headline): NewsItem => ({ id: `n-${h.id}`, kind: "headline", farm, symbol: h.symbol, line: `Chief, word from the ${name(farm)}:`, at: h.at, until: h.at + DAY, story: h });

/** "today" or "tomorrow" on the player's own calendar, until it happens. */
export function dayWord(at: number, now: number): "today" | "tomorrow" | null {
  if (at <= now) return null;
  const t = new Date(now), day = (n: number) => new Date(t.getFullYear(), t.getMonth(), t.getDate() + n).getTime();
  return at < day(1) ? "today" : at < day(2) ? "tomorrow" : null;
}
/** A card that says "tomorrow" is wrong after midnight. */
const endOf = (at: number, when: "today" | "tomorrow") => (when === "today" ? at : new Date(at).setHours(0, 0, 0, 0));

/** How a trade ended. Nothing for a trade the player packed up. */
export function closeNews(farm: FarmId, e: { reason: CloseReason; net: number; at: number; good: Good }): NewsItem | null {
  if (e.reason === "manual") return null;
  const how = { liquidated: "burned down", stopLoss: "held its line and packed up", bell: "raised its full shield and packed up" }[e.reason];
  const result = e.net >= 0 ? `banked ${usd(e.net)}` : `lost ${usd(e.net)}`;
  return { id: `v-${farm}-${e.at}`, kind: "village", farm, symbol: e.good, line: `Chief, the ${name(farm)} has ${how}. It ${result} USDC.`, at: e.at, until: e.at + DAY };
}

/** Half an hour before a farm's market opens or closes. */
export function hoursNews(farm: FarmId, m: MarketInfo | undefined, now: number): NewsItem | null {
  const { open, next } = hoursOf(m, now);
  if (!m || !next || next - now > SOON) return null;
  const min = Math.max(1, Math.round((next - now) / 60_000));
  return { id: `h-${m.symbol}-${next}`, kind: "calendar", farm, symbol: m.symbol, line: `Chief, the ${name(farm)}'s market (${m.symbol}) ${open ? "closes" : "opens"} in ${min} minute${min > 1 ? "s" : ""}.`, at: now, until: next };
}

export function earningsNews(farm: FarmId, m: MarketInfo | undefined, now: number): NewsItem[] {
  return (m?.earnings ?? []).flatMap((e) => {
    const when = dayWord(e.at, now);
    if (!when) return [];
    const hour = e.hour ? ` ${e.hour} the market ${e.hour === "before" ? "opens" : "closes"}` : "";
    return [{ id: `e-${m!.symbol}-${e.at}-${when}`, kind: "calendar" as const, farm, symbol: m!.symbol, line: `Chief, the owners behind the ${name(farm)} (${m!.symbol}) report their takings ${when}${hour}.`, at: now, until: endOf(e.at, when) }];
  });
}

export function macroNews(dates: readonly { at: string; title: string }[], now: number): NewsItem[] {
  return dates.flatMap((d) => {
    const at = Date.parse(d.at), when = dayWord(at, now);
    return when ? [{ id: `m-${d.at}-${when}`, kind: "calendar" as const, farm: null, symbol: null, line: `Chief, the kingdom announces ${d.title} ${when}. Markets may stir.`, at: now, until: endOf(at, when) }] : [];
  });
}

/** The farms as the player left them. */
export interface Left {
  at: number;
  farms: Partial<Record<FarmId, { openedAt: number; funding: number; net: number }>>;
}
export interface Found {
  position: { openedAt: number; fundingPaid: number; netPnl: number } | null;
  close: { reason: CloseReason; at: number } | null;
}
export const AWAY_MS = 10 * 60_000;

/** One summary after ten minutes or more away. Nothing when no farm was working. */
export function awayNews(left: Left, farms: Record<FarmId, Found>, now: number): NewsItem | null {
  const ids = Object.keys(left.farms) as FarmId[];
  if (!ids.length || now - left.at < AWAY_MS) return null;
  const said: string[] = [];
  let rent = 0, was = 0, is = 0, still = 0;
  for (const id of ids) {
    const before = left.farms[id]!, { position: p, close } = farms[id];
    if (p?.openedAt === before.openedAt) {
      rent += p.fundingPaid - before.funding;
      was += before.net;
      is += p.netPnl;
      still++;
    } else if (close && close.at > left.at) {
      said.push(`the ${name(id)} ${{ liquidated: "burned down", stopLoss: "held its line and packed up", bell: "raised its full shield and packed up", manual: "packed up" }[close.reason]}`);
    }
  }
  if (Math.abs(rent) >= 0.005) said.push(`the rent collector ${rent > 0 ? "took" : "paid out"} ${usd(rent)} USDC`);
  if (still) said.push(`takings on your working farm${still > 1 ? "s" : ""} went from ${signed(was)} to ${signed(is)} USDC`);
  if (!said.length) return null;
  const text = said.length > 1 ? `${said.slice(0, -1).join(", ")} and ${said.at(-1)}` : said[0];
  return { id: `a-${left.at}`, kind: "village", farm: ids.length === 1 ? ids[0] : null, symbol: null, line: `Chief, while you were away: ${text}.`, at: now, until: null };
}
