// Winter on the island: it snows from 1 December to 5 January, and snow lies on part of the land. Then it melts day by
// day until 15 January, when the land is back to normal. Decoration only: it says nothing about any market. Pure, tested.

/** In January: the last day it snows, and the first day with no snow left on the land. */
const LAST = 5, CLEAR = 15;

/** Whether snow falls on a date, by the player's own calendar. */
export const snowingOn = (d: Date) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= LAST);

/** How much snow lies on a date, 0 (none) to 1 (as long as it snows), by the player's own calendar. Changes once a day. */
export function snowOn(d: Date): number {
  if (snowingOn(d)) return 1;
  return d.getMonth() === 0 ? Math.max(0, (CLEAR - d.getDate()) / (CLEAR - LAST)) : 0;
}

/** Snowmen in ground px, one per frame of snowman.webp. They melt from the last to the first. */
export const SNOWMEN: [number, number][] = [
  [-390, 770],
  [770, 1130],
  [-960, 570],
  [1240, 1140],
  [330, 860],
  [1120, 480],
];

/** The snowmen still standing with this much snow. */
export const standing = (snow: number) => SNOWMEN.slice(0, Math.ceil(snow * SNOWMEN.length));
