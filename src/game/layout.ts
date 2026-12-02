// Scene layout in world pixels (1440 × 900), from SPEC.md "Scene layout".
// Home bottom left, road to a market square in the centre, three stalls in a row,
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
export const SQUARE: Point = { x: 760, y: 420 };

/** The three stalls run along the isometric axis, toward the flood edge. */
export const STALLS: Record<Good, Point> = {
  SOL: { x: 580, y: 500 },
  BTC: { x: 760, y: 410 },
  ETH: { x: 940, y: 320 },
};

export const GOOD_NAME: Record<Good, "meat" | "fish" | "grain"> = { SOL: "meat", BTC: "fish", ETH: "grain" };

/** Where the trader stands to run a stall: beside it, clear of the price tag. */
export const stallFront = (good: Good): Point => ({ x: STALLS[good].x - 88, y: STALLS[good].y + 22 });

/** Road from the hut door to the edge of the square. */
export const ROAD: Point[] = [HOME.door, { x: 380, y: 700 }, { x: 470, y: 640 }];

/** Full walking path from home to a stall. Reverse it to walk home. */
export const pathToStall = (good: Good): Point[] => [...ROAD, stallFront(good)];

/** Coin chest: on the ground beside the trader. */
export const chestSpot = (good: Good): Point => {
  const f = stallFront(good);
  return { x: f.x - 12, y: f.y + 40 };
};

/** Buyer queue: slot i runs from the stall's right side down the isometric axis. */
export const buyerSlot = (good: Good, i: number): Point => ({
  x: STALLS[good].x + 70 + i * 22,
  y: STALLS[good].y + 30 + i * 11,
});

/** Flood front: travels from the flood edge (flood = 0) to the stall (flood = 1). */
export const floodFront = (good: Good, flood: number): Point => {
  const t = Math.min(1, Math.max(0, flood));
  return {
    x: FLOOD_EDGE.x + (STALLS[good].x + 40 - FLOOD_EDGE.x) * t,
    y: FLOOD_EDGE.y + (STALLS[good].y - 30 - FLOOD_EDGE.y) * t,
  };
};
