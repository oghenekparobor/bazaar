// Scene layout in world pixels (1440 × 900), from SPEC.md "Scene layout".
// Home bottom left, three farm plots in a row across the top and centre, one sales desk centre front,
// flood edge top right, watchtower top left.

import type { Good } from "@/engine/types";

export const WORLD = { width: 1440, height: 900 } as const;

export interface Point {
  x: number;
  y: number;
}

export const HOME = { hut: { x: 230, y: 700 }, vault: { x: 345, y: 760 }, door: { x: 250, y: 765 } } as const;
export const WATCHTOWER: Point = { x: 170, y: 250 };
export const FLOOD_EDGE: Point = { x: 1290, y: 150 };

/** Each farm is an isometric plot this size (a diamond), centred on its point. */
export const PLOT = { w: 300, h: 150 } as const;

/** The three plots run along the isometric axis, toward the flood edge. */
export const FARMS: Record<Good, Point> = {
  SOL: { x: 520, y: 440 },
  BTC: { x: 750, y: 325 },
  ETH: { x: 980, y: 210 },
};

/** What the player sees: the farm, and the produce it sells. */
export const FARM_NAME: Record<Good, "maize field" | "cattle pen" | "tree lot"> = { SOL: "maize field", BTC: "cattle pen", ETH: "tree lot" };
export const PRODUCE: Record<Good, "maize" | "meat" | "logs"> = { SOL: "maize", BTC: "meat", ETH: "logs" };
/** Sprite family per farm. */
export const FARM_KIND: Record<Good, "maize" | "cattle" | "trees"> = { SOL: "maize", BTC: "cattle", ETH: "trees" };

/** The one sales desk, shared by all three farms. */
export const DESK: Point = { x: 800, y: 640 };
/** Where the cash stack sits on the desk, and where the bell hangs beside it. */
export const CASH_SPOT: Point = { x: DESK.x + 34, y: DESK.y - 44 };
export const BELL_SPOT: Point = { x: DESK.x + 108, y: DESK.y - 96 };
/** Where carriers hand produce over: the back of the desk, facing the farms. */
export const DESK_DROP: Point = { x: DESK.x - 20, y: DESK.y - 50 };

/** Produce pile: in front of the plot's bottom corner. */
export const pileSpot = (good: Good): Point => ({ x: FARMS[good].x + 40, y: FARMS[good].y + PLOT.h / 2 + 26 });

/** Where worker k (0..2) of the crew works inside the plot. */
export const workSpot = (good: Good, k: number): Point => {
  const f = FARMS[good];
  const spots = [
    { x: f.x - 10, y: f.y + 40 },
    { x: f.x - 75, y: f.y + 12 },
    { x: f.x + 55, y: f.y + 10 },
  ];
  return spots[k % spots.length];
};

/** Lane from the hut door up toward the farms. */
export const ROAD: Point[] = [HOME.door, { x: 340, y: 665 }, { x: 440, y: 590 }];

/** Just in front of a plot, where the lane meets it. */
const plotFront = (good: Good): Point => ({ x: FARMS[good].x - 30, y: FARMS[good].y + PLOT.h / 2 + 30 });

/** Full walking path from home to worker k's spot on a farm. Reverse it to walk home. */
export const pathToFarm = (good: Good, k: number): Point[] => [...ROAD, plotFront(good), workSpot(good, k)];

/** Buyer queue: slot i runs left from the desk. */
export const buyerSlot = (i: number): Point => ({
  x: DESK.x - 100 - i * 24,
  y: DESK.y + 14 + (i % 2) * 8,
});

/** Flood front: travels from the flood edge (flood = 0) to the farm (flood = 1). */
export const floodFront = (good: Good, flood: number): Point => {
  const t = Math.min(1, Math.max(0, flood));
  const to = { x: FARMS[good].x + 70, y: FARMS[good].y - 20 };
  return {
    x: FLOOD_EDGE.x + (to.x - FLOOD_EDGE.x) * t,
    y: FLOOD_EDGE.y + (to.y - FLOOD_EDGE.y) * t,
  };
};
