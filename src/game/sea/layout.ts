// Where things sit on the sea (SPEC-UPDATE-3.md "Layout and movement"). Pure: no drawing, no data fetching.
// All sizes are in scene units: the sea is drawn 760 units tall (the design's scene) and scaled to the screen.
// Along the coast (x): sort order, nearest the home ship first. Out from the coast (y): risk, one lane per stage.
// The coast is at the bottom of the screen; the trench is furthest out, at the top.

import type { Lane } from "../seaMapping";

/** Height of the scene in scene units. */
export const SCENE_H = 760;
/** Screen px per scene unit, from the height of the sea. */
export const sceneScale = (viewH: number) => Math.max(0.55, viewH / SCENE_H);
/** Where the shore's foam starts, and where the sand starts. */
export const SHORE_Y = 704;
export const SAND_Y = 730;
/** The home ship at the left end. Boats start after it. */
export const HOME_W = 340;
/** Distance between two boats along the coast. */
export const SLOT_W = 170;
/** Milliseconds a boat takes to sail to a new lane. */
export const LANE_MS = 2000;

/** Waterline of each lane. The shallows have two rows, used alternately along the coast. */
const LANE_ROWS: Record<Lane, number[]> = { 4: [182], 3: [327], 2: [472], 1: [610, 696] };
/** The top of each lane's band of water. */
export const LANE_TOP: Record<Lane, number> = { 4: 0, 3: 200, 2: 345, 1: 490 };

/** Waterline of a lane for the boat in a slot. */
export function laneY(lane: Lane, slot = 0): number {
  const rows = LANE_ROWS[lane];
  return rows[((slot % rows.length) + rows.length) % rows.length];
}

/** A stable number in [-1, 1) for an id, so a boat keeps the same small offsets every visit. */
export function wobble(id: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 2000) / 1000 - 1;
}

/** Left of the first slot, and the x of a boat's centre in slot i. */
export const FIRST_SLOT_X = HOME_W + 20;
export const slotX = (i: number, id: string) => FIRST_SLOT_X + i * SLOT_W + SLOT_W / 2 + wobble(id, 1) * 9;

/** Lane y while sailing from one lane to another (eased). */
export function sailingY(from: Lane, to: Lane, since: number, now: number, slot = 0): number {
  const a = laneY(from, slot), b = laneY(to, slot), k = Math.max(0, Math.min(1, (now - since) / LANE_MS));
  const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
  return a + (b - a) * e;
}

/**
 * The slot order after a refresh. Slots the player can see, and slots of boats still leaving, keep what they hold
 * (a boat never changes place while watched). Every other slot is filled from the fresh sort order, skipping
 * ids that are pinned elsewhere. Fresh ids that find no slot are added at the end.
 */
export function reslot(old: (string | null)[], fresh: string[], pinned: Set<number>): (string | null)[] {
  const kept = new Set<string>();
  for (const i of pinned) if (old[i]) kept.add(old[i]!);
  const queue = fresh.filter((id) => !kept.has(id));
  const out = old.map((id, i) => (pinned.has(i) ? id : (queue.shift() ?? null)));
  // Trailing empty slots are dropped, so the sea ends where the boats end.
  while (out.length && out[out.length - 1] == null && !pinned.has(out.length - 1)) out.pop();
  return [...out, ...queue];
}
