// Whales (SPEC-UPDATE-4.md Part A): one real order far larger than usual for its market. Pure, with unit tests.
// A whale is drawn at sea and never ranked, listed or announced. Liquidations never make a whale.

import type { WhaleSighting, WhaleTier } from "./types";

export const WHALE_FLOOR_USDC = 25_000;
export const WHALE_MIN_SAMPLES = 200;
export const WHALE_PERCENTILE = 0.99;
/** A whale stays up this long, then dives. Its ripples last a little longer. */
export const WHALE_UP_MS = 20_000;
export const WHALE_RIPPLE_MS = 5_000;
/** Never drawn once the trade is older than this. */
export const WHALE_MAX_AGE_MS = 10 * 60_000;
/** At most this many on screen, and one per market in this window (the larger wins). */
export const WHALE_MAX_SHOWN = 3;
export const WHALE_MARKET_GAP_MS = 30_000;

/** One fill from the public market feed. */
export interface Fill {
  signature: string;
  /** Signed base size: positive when the taker bought. */
  baseQty: number;
  price: number;
  at: number;
  liquidation: boolean;
}

export interface OrderGroup {
  signature: string;
  notionalUsdc: number;
  avgPrice: number;
  side: "buy" | "sell" | null;
  at: number;
}

/** Fills that share one transaction are one order. Liquidations are left out: a forced close is not a choice. */
export function groupFills(fills: Fill[]): OrderGroup[] {
  const by = new Map<string, { size: number; quote: number; signed: number; at: number }>();
  for (const f of fills) {
    if (f.liquidation || !(f.price > 0) || !f.baseQty) continue;
    const g = by.get(f.signature) ?? { size: 0, quote: 0, signed: 0, at: f.at };
    const size = Math.abs(f.baseQty);
    g.size += size;
    g.quote += size * f.price;
    g.signed += f.baseQty;
    g.at = Math.max(g.at, f.at);
    by.set(f.signature, g);
  }
  return [...by].map(([signature, g]) => ({
    signature,
    notionalUsdc: Math.round(g.quote * 100) / 100,
    avgPrice: g.quote / g.size,
    side: g.signed > 0 ? "buy" : g.signed < 0 ? "sell" : null,
    at: g.at,
  }));
}

/** The size only the top 1% of a market's orders reached in the last day, never below the floor. */
export function whaleThreshold(orderSizes24h: number[], floor = WHALE_FLOOR_USDC): number {
  if (orderSizes24h.length < WHALE_MIN_SAMPLES) return floor;
  const s = [...orderSizes24h].sort((a, b) => a - b), p = s[Math.min(s.length - 1, Math.ceil(WHALE_PERCENTILE * s.length) - 1)];
  return Math.max(floor, p);
}

/** 1 whale (1x to under 3x), 2 great whale (3x to under 10x), 3 leviathan (10x and over). */
export function whaleTier(notionalUsdc: number, thresholdUsdc: number): WhaleTier | null {
  if (!(thresholdUsdc > 0) || notionalUsdc < thresholdUsdc) return null;
  return notionalUsdc < thresholdUsdc * 3 ? 1 : notionalUsdc < thresholdUsdc * 10 ? 2 : 3;
}

/** The limits: none older than 10 minutes, one per market per 30 seconds (the larger), the 3 newest. */
export function pickVisible(sightings: WhaleSighting[], now: number): WhaleSighting[] {
  const kept: WhaleSighting[] = [];
  for (const w of [...sightings].sort((a, b) => b.notionalUsdc - a.notionalUsdc)) {
    if (now - w.at > WHALE_MAX_AGE_MS) continue;
    if (kept.some((k) => k.symbol === w.symbol && Math.abs(k.at - w.at) < WHALE_MARKET_GAP_MS)) continue;
    kept.push(w);
  }
  return kept.sort((a, b) => b.at - a.at).slice(0, WHALE_MAX_SHOWN);
}

export const WHALE_NAMES: Record<WhaleTier, string> = { 1: "Whale", 2: "Great whale", 3: "Leviathan" };
