// The three farms on the island (Market Day design). Each farm is one Phoenix market.
// x, y are island units (the renderer multiplies by 4 for ground pixels).

import type { Good } from "@/engine/types";

export type FarmId = "gold" | "lumber" | "meat";

export interface Farm {
  id: FarmId;
  good: Good;
  /** What the farm produces, capitalised: "Gold". */
  produce: string;
  /** "Gold mine". */
  name: string;
  /** Awning / dot colour. */
  colour: string;
  x: number;
  y: number;
}

export const FARMS: Record<Good, Farm> = {
  BTC: { id: "lumber", good: "BTC", produce: "Lumber", name: "Tree park", colour: "#3f9a6a", x: 175, y: 95 },
  ETH: { id: "meat", good: "ETH", produce: "Meat", name: "Meat farm", colour: "#d1453b", x: 140, y: 205 },
  SOL: { id: "gold", good: "SOL", produce: "Gold", name: "Gold mine", colour: "#e0b42c", x: 360, y: 80 },
};

/** Island order (left to right in the dock): lumber, meat, gold. */
export const FARM_ORDER: Good[] = ["BTC", "ETH", "SOL"];

export const FARM_NAME: Record<Good, string> = { BTC: FARMS.BTC.name, ETH: FARMS.ETH.name, SOL: FARMS.SOL.name };

export const goodOfFarm = (id: FarmId): Good => FARM_ORDER.find((g) => FARMS[g].id === id)!;
