"use client";

// No connection (SPEC-STORE.md): a plain screen over the game until the phone is back online. Trades live on Phoenix,
// not in the page, so nothing is lost while it shows.

import { useSyncExternalStore } from "react";

const watch = (fn: () => void) => {
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  return () => {
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
  };
};

export function Offline() {
  const online = useSyncExternalStore(watch, () => navigator.onLine, () => true);
  if (online) return null;
  return (
    <div role="alert" className="fixed inset-0 z-[100] flex items-center justify-center bg-[rgba(22,28,46,.85)] p-6">
      <div className="md-panel max-w-[340px] p-5 text-center text-[17px] font-bold leading-snug">No connection. Your trades are safe on Phoenix. Reconnecting.</div>
    </div>
  );
}
