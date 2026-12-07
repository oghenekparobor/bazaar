// The one door to Mixpanel (SPEC-ANALYTICS.md). Nothing else in the app knows about it, and no money figure comes from it.
// It sends by itself what Mixpanel's own library would: no automatic capture, no session replay.
// ip=0: Mixpanel does not look up a location itself. The country alone comes from visitor.ts.
import { surface } from "@/lib/surface";
import { visitor } from "./visitor";

const TOKEN = process.env.NEXT_PUBLIC_MIXPANEL_TOKEN || "";
// The project is stored in the EU: the US address would accept events and drop them.
const URL = "https://api-eu.mixpanel.com/track/?ip=0";
const SHARE = "bazaar.shareUsage", DEVICE = "bazaar.device";

type Props = Record<string, string | number | boolean | null>;

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* kept until the page closes */
  }
};

/** Settings: "Share usage data". On by default. */
export const sharing = () => read(SHARE) !== "0";
export const setSharing = (on: boolean) => write(SHARE, on ? "1" : "0");

let memory = "";
function device() {
  memory ||= read(DEVICE) ?? "";
  if (!memory) write(DEVICE, (memory = crypto.randomUUID()));
  return memory;
}

/** A player is known by a code made from the address. The address itself is never sent. */
export async function playerCode(wallet: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`bazaar:${wallet}`));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}
let player: Promise<string> | null = null;
export const identify = (wallet: string | null) => void (player = wallet ? playerCode(wallet) : null);

export function track(event: string, props: Props = {}) {
  if (!TOKEN || typeof window === "undefined" || !sharing()) return;
  const time = Date.now(), who = player;
  void (async () => {
    const [user, about] = await Promise.all([who, visitor()]), id = device();
    const properties = { ...about, surface: surface(), ...props, token: TOKEN, time, $insert_id: crypto.randomUUID(), $device_id: id, distinct_id: user ?? `$device:${id}`, ...(user && { $user_id: user }) };
    await fetch(URL, { method: "POST", body: new URLSearchParams({ data: JSON.stringify([{ event, properties }]) }), keepalive: true });
  })().catch(() => {}); // blocked or offline: nothing depends on it
}

const step = (x: number, edges: readonly number[], names: readonly string[]) => names[edges.findIndex((e) => x < e)] ?? names[names.length - 1];
/** Ranges, never amounts. */
export const amountBucket = (usdc: number) => step(usdc, [10, 50, 250, 1000], ["under 10", "10 to 50", "50 to 250", "250 to 1,000", "over 1,000"]);
/** The result as a share of the coins put in. */
export const resultBucket = (share: number) => step(share, [-0.5, -0.02, 0.02, 0.5], ["large loss", "loss", "flat", "profit", "large profit"]);
export const durationBucket = (ms: number) => step(ms / 60_000, [5, 60, 1440], ["under 5 minutes", "5 to 60 minutes", "1 to 24 hours", "over a day"]);

/** What kind of error the player saw. Never the message: it can hold amounts. */
export const errorCode = (message: string): string =>
  (
    [
      [/cancelled in your wallet/i, "cancelled"],
      [/network fees/i, "no_fee_sol"],
      [/did not answer in time|expired/i, "network"],
      [/below Phoenix's smallest/i, "too_small"],
      [/at most/i, "leverage_limit"],
      [/did not fill/i, "not_filled"],
      [/order route/i, "route_down"],
      [/Load some coins|Load more coins|only have|Only .* at the market|Not enough USDC/i, "not_enough_coins"],
      [/more than you can take|can come home/i, "withdraw_limit"],
      [/live price/i, "no_price"],
      [/Phoenix did not accept/i, "refused"],
    ] as const
  ).find(([re]) => re.test(message))?.[1] ?? "other";
