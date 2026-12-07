"use client";

// The Android back button inside the Solana dApp Store app (SPEC-STORE.md). The store app goes back through the page's
// history, so the island keeps one spare entry on top: back closes the open panel first, then asks before leaving.
// Only in the store app: a browser's back button works as it always has.

import { useEffect } from "react";
import { surface } from "@/lib/surface";
import { gameStore } from "@/store/gameStore";
import { showToast, uiStore } from "@/store/uiStore";

const LEAVE_MS = 2500;

/** Closes the top panel. False when nothing was open. */
function closeOne(): boolean {
  const u = uiStore.getState(), g = gameStore.getState();
  if (u.sheet) return uiStore.setState({ sheet: null }), true;
  if (g.watchtower) return g.setWatchtower(false), true;
  if (u.hall) return uiStore.setState({ hall: false }), true;
  if (u.purse || u.expanded) return uiStore.setState({ purse: false, expanded: false }), true;
  return false;
}

export function ShellBack() {
  useEffect(() => {
    if (surface() !== "seeker") return;
    // Same address, marked as the spare. Next.js adds its own state to the entry, so going back does not reload the page.
    const arm = () => window.history.pushState({ bazaarSpare: true }, "", window.location.href);
    let rearm: ReturnType<typeof setTimeout> | null = null;
    const onBack = () => {
      if (closeOne()) return arm();
      // Nothing open: this back used the spare entry. The next one leaves the app, unless it comes too late.
      showToast("Leaving Bazaar?", "Press back again to close the app.", "#f2c14e");
      rearm = setTimeout(arm, LEAVE_MS);
    };
    // Back from the sea lands on the spare entry already: one is enough.
    if (!(window.history.state as { bazaarSpare?: boolean } | null)?.bazaarSpare) arm();
    window.addEventListener("popstate", onBack);
    return () => {
      window.removeEventListener("popstate", onBack);
      if (rearm) clearTimeout(rearm);
    };
  }, []);
  return null;
}
