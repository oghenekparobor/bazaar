// The three farms on the island (Market Day design). A farm keeps its look; which Phoenix market it trades is the
// player's choice (SPEC-UPDATE-2.md). x, y are island units (the renderer multiplies by 4 for ground pixels).

import { DEFAULT_ASSIGNMENTS, FARM_IDS, type FarmId, type Good } from "@/engine/types";

export interface Place {
  id: FarmId;
  /** What the farm produces, capitalised: "Gold". */
  produce: string;
  /** "Gold mine". */
  name: string;
  /** Awning / dot colour. */
  colour: string;
  x: number;
  y: number;
}

export const PLACES: Record<FarmId, Place> = {
  lumber: { id: "lumber", produce: "Wood", name: "Tree lot", colour: "#3f9a6a", x: 175, y: 95 },
  meat: { id: "meat", produce: "Meat", name: "Cattle pen", colour: "#d1453b", x: 140, y: 205 },
  gold: { id: "gold", produce: "Gold", name: "Gold mine", colour: "#e0b42c", x: 360, y: 80 },
};

/** Island order (left to right in the dock). */
export const FARM_ORDER: readonly FarmId[] = ["lumber", "meat", "gold"];

export type Assigned = Record<FarmId, Good>;

/** The farm a market is on, or null. */
export const farmIdOf = (assigned: Assigned, good: string | null | undefined): FarmId | null => FARM_IDS.find((f) => assigned[f] === good) ?? null;

/** How to name a market: by the farm it is on, else by its ticker (old records, other traders). */
export const farmOf = (assigned: Assigned, good: Good): Pick<Place, "name" | "produce" | "colour"> => {
  const id = farmIdOf(assigned, good);
  return id ? PLACES[id] : { name: good, produce: good, colour: "#8a94a6" };
};

/** The markets the World shows, in island order. */
export const WORLD_GOODS: Good[] = FARM_ORDER.map((f) => DEFAULT_ASSIGNMENTS[f]);
/** The World draws every trader's markets on the farms they start on. */
export const homeFarm = (good: Good) => farmOf(DEFAULT_ASSIGNMENTS, good);
