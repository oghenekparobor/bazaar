// What is known about a visitor besides what they do: country, device, and the site they came from (SPEC-ANALYTICS.md).
// Names starting with $ or mp_ are Mixpanel's own, so its built-in reports pick them up.

export type About = Record<string, string | number>;

const first = (s: string, list: readonly (readonly [string, RegExp])[]) => {
  for (const [name, re] of list) {
    const m = re.exec(s);
    if (m) return { name, version: m[1] ? parseInt(m[1]) : null };
  }
  return null;
};

/** Order matters: most browsers also claim to be Chrome or Safari. */
const BROWSERS = [
  ["Microsoft Edge", /Edg(?:e|A|iOS)?\/(\d+)/],
  ["Opera", /OPR\/(\d+)/],
  ["Samsung Internet", /SamsungBrowser\/(\d+)/],
  ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/],
  ["Chrome", /(?:Chrome|CriOS)\/(\d+)/],
  ["Safari", /Version\/(\d+).*Safari/],
] as const;
const SYSTEMS = [
  ["iOS", /iPhone|iPad|iPod/],
  ["Android", /Android/],
  ["Windows", /Windows/],
  ["Mac OS X", /Macintosh/],
  ["Chrome OS", /CrOS/],
  ["Linux", /Linux/],
] as const;

/** touch: an iPad says it is a Mac, but a Mac has no touch screen. */
export function deviceOf(ua: string, touch: boolean): About {
  const b = first(ua, BROWSERS), ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && touch);
  const os = ipad ? "iOS" : first(ua, SYSTEMS)?.name;
  const device_type = ipad || (/Android/.test(ua) && !/Mobile/.test(ua)) ? "tablet" : /Mobi|iPhone|iPod/.test(ua) ? "phone" : "computer";
  return { device_type, ...(os && { $os: os }), ...(b && { $browser: b.name }), ...(b?.version && { $browser_version: b.version }) };
}

/** The site and campaign that brought the visitor. Only the site's name: a full address can hold anything. */
export function cameFrom(referrer: string, search: string, host: string): About {
  let site = "$direct";
  try {
    const h = new URL(referrer).hostname;
    if (h && h !== host) site = h;
  } catch {
    /* typed in, or hidden by the other site */
  }
  const out: About = { $initial_referring_domain: site }, q = new URLSearchParams(search);
  for (const k of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) {
    const v = q.get(k);
    if (v) out[k] = v.slice(0, 100);
  }
  return out;
}

const FROM = "bazaar.cameFrom";

/** Kept from the first visit, so a later trade still shows what brought the player. */
function origin(): About {
  try {
    const kept = localStorage.getItem(FROM);
    if (kept) return JSON.parse(kept) as About;
  } catch {
    /* no storage */
  }
  const now = cameFrom(document.referrer, location.search, location.hostname);
  try {
    localStorage.setItem(FROM, JSON.stringify(now));
  } catch {
    /* no storage */
  }
  return now;
}

async function country(): Promise<About> {
  try {
    const r = await fetch("/api/country", { signal: AbortSignal.timeout(2000) });
    const { country: c } = (await r.json()) as { country: string | null };
    return c ? { mp_country_code: c } : {};
  } catch {
    return {}; // the event goes without it
  }
}

let about: Promise<About> | null = null;
/** Read once per page load. */
export const visitor = () =>
  (about ??= (async () => {
    const here: About = { ...deviceOf(navigator.userAgent, navigator.maxTouchPoints > 1), $screen_width: screen.width, $screen_height: screen.height, language: navigator.language, ...origin() };
    return { ...here, ...(await country()) };
  })());
