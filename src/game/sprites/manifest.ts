// Every sprite the scene uses, named after SPEC.md "Sprites needed".
// To swap in Claude Design's art: put the PNG in public/assets/ and set `file` below.
// Anything without a file is drawn as a simple placeholder shape (see placeholders.ts).

const s = (w: number, h: number) => ({ file: null, w, h });

export const SPRITES = {
  // Worker: idle (also used for walking, with a bob), working each farm, carrying produce (or IOU slips for shorts)
  "worker-idle": s(26, 46),
  "worker-maize": s(36, 46),
  "worker-cattle": s(36, 46),
  "worker-trees": s(36, 46),
  "worker-carry-maize": s(30, 50),
  "worker-carry-meat": s(30, 50),
  "worker-carry-logs": s(30, 50),
  "worker-carry-iou": s(30, 50),

  // Farms: the whole plot. Idle, worked, flooding, washed away. Regrowing is the crop items below popping back.
  "farm-maize-idle": s(300, 180),
  "farm-maize-work": s(300, 180),
  "farm-maize-flooding": s(300, 180),
  "farm-maize-washed": s(300, 180),
  "farm-cattle-idle": s(300, 180),
  "farm-cattle-work": s(300, 180),
  "farm-cattle-flooding": s(300, 180),
  "farm-cattle-washed": s(300, 180),
  "farm-trees-idle": s(300, 180),
  "farm-trees-work": s(300, 180),
  "farm-trees-flooding": s(300, 180),
  "farm-trees-washed": s(300, 180),

  // What grows on each plot, harvested and respawning while a crew works
  "crop-maize": s(18, 38),
  "crop-cattle": s(38, 26),
  "crop-trees": s(34, 58),

  // Produce pile in front of the farm: three sizes (crew of 1, 2, 3), and empty crates with IOU tags for shorts
  "pile-maize-1": s(64, 46),
  "pile-maize-2": s(64, 46),
  "pile-maize-3": s(64, 46),
  "pile-meat-1": s(64, 46),
  "pile-meat-2": s(64, 46),
  "pile-meat-3": s(64, 46),
  "pile-logs-1": s(64, 46),
  "pile-logs-2": s(64, 46),
  "pile-logs-3": s(64, 46),
  "pile-iou-1": s(64, 46),
  "pile-iou-2": s(64, 46),
  "pile-iou-3": s(64, 46),

  // Sales desk: empty, with produce (or IOU pre-orders), washed away
  "desk-empty": s(180, 96),
  "desk-long": s(180, 96),
  "desk-short": s(180, 96),
  "desk-washed": s(180, 96),

  // Buyer NPC: walking in and out, queuing happy, queuing angry waving an IOU
  "buyer-walk": s(20, 40),
  "buyer-happy": s(20, 40),
  "buyer-angry": s(24, 40),

  // Cash stack on the desk: empty to tall in five steps
  "cash-0": s(56, 60),
  "cash-1": s(56, 60),
  "cash-2": s(56, 60),
  "cash-3": s(56, 60),
  "cash-4": s(56, 60),

  // Storm: thunderclouds, rain, rising flood water
  "storm-clouds": s(64, 64),
  "storm-rain": s(64, 72),
  "flood-water": s(96, 96),

  // Gutter and bell
  gutter: s(160, 24),
  "bell-hanging": s(28, 40),
  "bell-ringing": s(36, 40),

  // Scenery
  hut: s(150, 130),
  vault: s(70, 60),
  watchtower: s(80, 170),
} as const satisfies Record<string, { file: string | null; w: number; h: number }>;

export type SpriteKey = keyof typeof SPRITES;
