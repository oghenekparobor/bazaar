// 48 made-up open trades for the sea on sample data (SPEC-UPDATE-3.md step W3). Shown only with ?sample=1, always
// tagged "Sample data", never presented as live. The wallets are random strings, not real traders.

import type { MarketWeather, WhaleSighting, WhaleTier, WorldBoat } from "./types";

const ABC = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const SYMBOLS: [string, WorldBoat["assetClass"], number][] = [
  ["SOL", "crypto", 142],
  ["BTC", "crypto", 43_300],
  ["ETH", "crypto", 1_330],
  ["HYPE", "crypto", 31],
  ["NVDA", "equity", 181],
  ["SPY", "etf", 612],
  ["GOLD", "commodity", 2_650],
  ["EURUSD", "fx", 1.08],
];

export function sampleBoats(now: number): WorldBoat[] {
  let seed = 20261206;
  const r = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0), seed / 2 ** 32);
  const wallet = () => Array.from({ length: 44 }, () => ABC[Math.floor(r() * ABC.length)]).join("");
  // A dozen traders, so some boats share a hull colour.
  const traders = Array.from({ length: 12 }, wallet);
  return Array.from({ length: 48 }, (_, i) => {
    const [symbol, assetClass, price] = SYMBOLS[i % SYMBOLS.length];
    const side = r() < 0.55 ? "long" : "short";
    // Every lane and stage, more boats in the calm water.
    const danger = i % 11 === 5 ? 0.96 : [0.05, 0.12, 0.2, 0.3, 0.42, 0.55, 0.7, 0.8][Math.floor(r() * 8)];
    const notionalUsdc = [250, 700, 4_000, 12_000, 60_000, 240_000][Math.floor(r() * 6)] * (0.8 + r() * 0.4);
    const pnlPct = i % 13 === 0 ? 0 : (r() - 0.45) * 0.16;
    const entryPrice = price, markPrice = price * (1 + (side === "long" ? pnlPct : -pnlPct)), size = notionalUsdc / markPrice;
    const leverage = 1 + r() * 18;
    return {
      id: `sample-${i}`,
      authority: traders[Math.floor(r() * traders.length)],
      symbol,
      assetClass,
      side,
      size,
      entryPrice,
      markPrice,
      liqPrice: side === "long" ? entryPrice * (1 - 0.9 / leverage) : entryPrice * (1 + 0.9 / leverage),
      notionalUsdc,
      leverage,
      workers: leverage < 4 ? 1 : leverage < 10 ? 2 : 3,
      danger,
      pnlUsdc: pnlPct * size * entryPrice,
      pnlPct,
      hasStop: i % 7 === 3 ? true : null,
      openedAt: now - (10 + Math.floor(r() * 600)) * 60_000,
      readAt: now,
    } satisfies WorldBoat;
  });
}

/** Three made-up whales for the sample sea: a buy, a great sell and a leviathan. They stay up for review. */
export function sampleWhales(now: number, authorities: string[]): WhaleSighting[] {
  const one = (id: string, symbol: string, notionalUsdc: number, avgPrice: number, side: "buy" | "sell", tier: WhaleTier, ago: number, who = 0): WhaleSighting => ({
    id: `sample-whale-${id}`, symbol, notionalUsdc, avgPrice, side, tier, thresholdUsdc: 25_000, authority: authorities[who] ?? null, at: now - ago, readAt: now,
  });
  return [one("a", "SOL", 48_000, 142.3, "buy", 1, 40_000, 0), one("b", "BTC", 120_000, 43_310, "sell", 2, 20_000, 3), one("c", "ETH", 410_000, 1_331, "buy", 3, 5_000, 6)];
}

/** Sample weather: a breeze, a strong wind and a calm. */
export const sampleWeather = (now: number): MarketWeather[] =>
  SYMBOLS.map(([symbol], i) => ({ symbol, windRatio: [1, 1.8, 0.5][i % 3], range5m: [0.004, 0.007, 0.002][i % 3], wind: (["breeze", "strong", "calm"] as const)[i % 3], squall: null, readAt: now }));
