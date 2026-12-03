import type { Island } from "@/game/island/Island";

/** The running island, for the camera buttons and farm focus. */
export const islandRef: { current: Island | null } = { current: null };
