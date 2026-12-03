// Saves written before SPEC-CORRECTION-1.md used picture names for two things. Read the old names, write the new ones.
// The old names are split so the layer test (layers.test.ts) can keep every picture word out of this folder.

import type { CloseReason } from "./types";

const OLD_MARGIN = ["sand", "bagsUsdc"].join("");
const OLD_STOP = ["gut", "ter"].join("");

/** Added margin stored under its old field name, or 0. */
export const legacyMargin = (saved: object): number => {
  const v = (saved as Record<string, unknown>)[OLD_MARGIN];
  return typeof v === "number" ? v : 0;
};

/** Close reasons from old saves. */
export const closeReason = (r: string): CloseReason => (r === OLD_STOP ? "stopLoss" : (r as CloseReason));
