// The World as an open sea (SPEC-UPDATE-3.md): one real open trade in, what its boat looks like out. Pure, no drawing.
// Sea words (boat, kraken, wreck) live here and in the scene; the World data keeps neutral trading words.

import { STALE_MS } from "@/world/types";

export type BoatSize = "skiff" | "sloop" | "galleon";
export type KrakenStage = "calm" | "shadow" | "gripping" | "wrapped" | "sunk";
export type Lane = 1 | 2 | 3 | 4;
export type SailShade = -5 | -4 | -3 | -2 | -1 | 0 | 1 | 2 | 3 | 4 | 5;

/** Notional in USDC where a skiff becomes a sloop, and a sloop a galleon. */
export const SLOOP_FROM = 1_000;
export const GALLEON_OVER = 25_000;
/** Hull colours: a trader's boats all share one. */
export const HULL_COLOURS = 12;

export function boatSize(notionalUsdc: number): BoatSize {
  return notionalUsdc < SLOOP_FROM ? "skiff" : notionalUsdc <= GALLEON_OVER ? "sloop" : "galleon";
}

/** Same thresholds as the bears on land, so both pictures always agree. */
export function krakenStage(danger: number): KrakenStage {
  return danger >= 1 ? "sunk" : danger >= 0.75 ? "wrapped" : danger >= 0.5 ? "gripping" : danger >= 0.25 ? "shadow" : "calm";
}

/** Distance from shore: one lane per stage; wrapped and sunk share the trench. */
export function laneFor(danger: number): Lane {
  return danger >= 0.75 ? 4 : danger >= 0.5 ? 3 : danger >= 0.25 ? 2 : 1;
}

/** Price result since entry, as a fraction, at which the sail deepens one more shade. */
const SHADE_STEPS = [0.01, 0.025, 0.05, 0.1];

/** Green above 0, red below, plain at exactly 0: five shades each way. */
export function sailShade(pnlPct: number): SailShade {
  if (!Number.isFinite(pnlPct) || pnlPct === 0) return 0;
  const a = Math.abs(pnlPct), step = 1 + SHADE_STEPS.filter((s) => a >= s).length;
  return (Math.sign(pnlPct) * step) as SailShade;
}

/** 0..11, the same for every boat of one wallet (FNV-1a over the address). */
export function hullColour(authority: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < authority.length; i++) {
    h ^= authority.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % HULL_COLOURS;
}

/** Older than 5 minutes: drawn faded. */
export function isStale(readAt: number, now: number): boolean {
  return now - readAt > STALE_MS;
}
