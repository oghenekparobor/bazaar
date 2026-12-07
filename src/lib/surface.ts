// Where the game is being played (SPEC-STORE.md): in a browser, or inside the Solana dApp Store app on a phone.
// The store app marks itself in its user agent. Its start address also carries ?shell=seeker, kept for the visit.

export type Surface = "web" | "seeker";

const KEY = "bazaar.shell";
export const SHELL_UA = "Solana Mobile Web Shell";

let known: Surface | null = null;

/** Browser only. Reads the start address once, then remembers it for the visit. */
export function surface(): Surface {
  if (known) return known;
  if (typeof window === "undefined") return "web";
  let flagged = false;
  try {
    if (new URLSearchParams(window.location.search).get("shell") === "seeker") window.sessionStorage.setItem(KEY, "seeker");
    flagged = window.sessionStorage.getItem(KEY) === "seeker";
  } catch {
    /* no storage: the user agent still tells */
  }
  return (known = flagged || navigator.userAgent.includes(SHELL_UA) ? "seeker" : "web");
}
