"use client";

// "What's new": shown once per browser for each release, to players who already know the game.
// To announce a new release, replace RELEASE with a new id and items: everyone sees it once more.

import { useEffect } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { useGameStore } from "@/store/gameStore";
import { useUi } from "@/store/uiStore";

export const RELEASE = {
  id: "2026-12-open-sea",
  title: "New at sea",
  items: [
    ["#4aa8cc", "#161c2e", "The open sea", "Tap Set sail, or your ship at the jetty. Every boat out there is one real trader's open trade on Phoenix."],
    ["#f2c14e", "#161c2e", "Copy a trader's harvest", "Tap a boat, then Copy this harvest. Your Trip panel opens on their market and side. You choose the coins, crew, bulls and bell, and you approve the trade yourself."],
    ["#d1453b", "#fff6e3", "Their result is not yours", "Copying a trade does not copy its result. Your entry, crew, and timing are different. Try it in Paper first."],
    ["#5a9e4b", "#fff6e3", "Lanterns on the masts", "Light a lantern on a trader to follow them. While the game is open, you get a notice when they open or close a trade. Nothing is ever copied for you."],
    ["#f2c14e", "#161c2e", "Every Phoenix market", "Farms are no longer only SOL, ETH and BTC. Change a farm's sign to any market on Phoenix and trade it."],
    ["#4aa8cc", "#161c2e", "News for your farms", "Headlines about the markets on your farms, so you can see what is moving the price."],
    ["#d1453b", "#fff6e3", "Three trades, kept apart", "Run up to 3 trades at once, one per farm. Each farm has its own coins, so a burn-down on one never touches the others."],
    ["#5a9e4b", "#fff6e3", "One-tap trading", "Set up a Privy wallet and your tap is the approval: no wallet popup for every trade."],
  ],
} as const;

/** Due: this release has not been seen in this browser. Set after load, so the server render never shows it. */
const dueStore = createStore<{ due: boolean }>(() => ({ due: false }));

const SEEN_KEY = "bazaar.releaseSeen";
const INTRO_KEY = "bazaar.introSeen";

function read(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function markSeen() {
  try {
    window.localStorage.setItem(SEEN_KEY, RELEASE.id);
  } catch {
    /* no storage: it shows again next visit */
  }
}

export function WhatsNew() {
  const due = useStore(dueStore, (s) => s.due);
  const intro = useUi((s) => s.onboard);
  const liveWarning = useGameStore((s) => s.liveWarning);

  useEffect(() => {
    if (read(SEEN_KEY) === RELEASE.id) return;
    // A first-time player gets the intro, which already covers all of this.
    if (read(INTRO_KEY) !== "1") return markSeen();
    dueStore.setState({ due: true });
  }, []);

  const open = due && !intro && !liveWarning;
  const close = () => {
    markSeen();
    dueStore.setState({ due: false });
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  return (
    <div className="absolute inset-0 z-[9] flex items-center justify-center overflow-y-auto p-3.5" style={{ background: "rgba(22,28,46,.6)" }} onClick={close}>
      <div role="dialog" aria-modal="true" aria-labelledby="whats-new-title" className="md-panel m-auto w-full max-w-[520px] overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-col gap-1 bg-[#161c2e] px-[18px] pb-3.5 pt-[18px] text-[#fff6e3]">
          <span id="whats-new-title" className="md-label text-[30px] leading-none">
            {RELEASE.title}
          </span>
          <span className="text-[15px] text-[#c8d2e0]">What changed since your last visit.</span>
        </div>
        <div className="flex flex-col gap-3 px-[18px] py-4">
          {RELEASE.items.map(([bg, fg, title, body]) => (
            <div key={title} className="grid grid-cols-[36px_minmax(0,1fr)] items-start gap-3">
              <div className="md-label flex h-9 w-9 items-center justify-center border-[3px] border-[#161c2e] text-base" style={{ background: bg, color: fg }} aria-hidden>
                ★
              </div>
              <div className="leading-snug">
                <div className="text-[17px] font-bold">{title}</div>
                <div className="text-sm text-[#3d3326]">{body}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="px-[18px] pb-[18px]">
          <button className="md-btn-gold min-h-[52px] w-full text-lg font-bold" onClick={close} autoFocus>
            Back to the market
          </button>
        </div>
      </div>
    </div>
  );
}
