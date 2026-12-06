// The sea's images, fetched and decoded once per page and shared by every visit to the sea.
// The island calls preloadSea() when it is idle, so the open sea is drawn at once when you set sail.

export const SEA_IMGS = [
  ...(["skiff", "sloop", "galleon"] as const).flatMap((s) => [`${s}_base`, `${s}_hulls`, `${s}_sails`, `wrap_${s}`]),
  "edge1", "edge2", "edge3", "fog", "glint", "lantern", "rain", "shore", "spout", "streak", "tentacle", "wreck", "homeship",
  "whale1_back", "whale1_fluke", "whale2_back", "whale2_fluke", "whale3_breach",
];
/** Island sprites the sea also draws (crew, harpooner, produce). */
const TS_IMGS = ["pB", "arch", "W", "M", "G"];

const loaded: Record<string, HTMLImageElement> = {};
let started = false;

function one(k: string, src: string) {
  const im = new Image();
  im.decoding = "async";
  im.src = src;
  // decode() keeps the first draw from stalling on a picture the browser has not unpacked yet.
  void im
    .decode()
    .then(() => (loaded[k] = im))
    .catch(() => (im.complete && im.naturalWidth ? (loaded[k] = im) : undefined));
}

/** Start fetching every sea image. Safe to call often: it runs once. */
export function preloadSea() {
  if (started || typeof window === "undefined") return;
  started = true;
  for (const k of SEA_IMGS) one(k, `/assets/sea/${k}.webp`);
  for (const k of TS_IMGS) one(k, `/assets/ts/${k}.webp`);
}

/** The images ready so far, keyed by name. The same object for the life of the page. */
export function seaImages(): Readonly<Record<string, HTMLImageElement>> {
  preloadSea();
  return loaded;
}
