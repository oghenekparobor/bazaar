// Screen state for the Market Day UI: which sheet is open, the toast, the intro. Not game state.

import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { FarmId, Timeframe } from "@/engine/types";

export type Sheet = "trade" | "load" | "guard" | "stalls" | "shop" | "help" | "wallet" | "toll" | "settings" | "picker" | "news" | null;

export interface Toast {
  title: string;
  sub: string;
  ink: string;
  id: number;
}

export interface UiStore {
  sheet: Sheet;
  /** Load sheet direction: home → market (in) or market → home (out). */
  loadDir: "in" | "out";
  /** Guard sheet tab. */
  guard: "stop" | "tp" | "fence" | "crew";
  /** The farm the market picker is for. */
  pickFor: FarmId;
  /** The Town hall (all records) is open, on the messenger's log when "news". */
  hall: boolean | "news";
  /** Phones: the coins panel is open (otherwise a floating button). */
  purse: boolean;
  /** Phones: ledger folded out. */
  expanded: boolean;
  /** Desktop trade bar folded to one line. */
  folded: boolean;
  /** Candle length on every price chart. */
  timeframe: Timeframe;
  toast: Toast | null;
  /** First visit: the Market Day intro. */
  onboard: boolean;
  open(sheet: Sheet): void;
  close(): void;
}

const INTRO_KEY = "bazaar.introSeen";

export const uiStore = createStore<UiStore>()((set) => ({
  sheet: null,
  loadDir: "in",
  guard: "stop",
  pickFor: "gold",
  hall: false,
  purse: false,
  expanded: false,
  folded: false,
  timeframe: "5m",
  toast: null,
  onboard: false,
  open: (sheet) => set({ sheet }),
  close: () => set({ sheet: null }),
}));

export const useUi = <T,>(selector: (s: UiStore) => T) => useStore(uiStore, selector);

let toastTimer: ReturnType<typeof setTimeout> | null = null;

/** Show a toast for 2.6 s. The tone colour picks the title ink, as in the design. */
export function showToast(title: string, sub: string, tone: string) {
  const ink =
    tone === "#7fd88f" || tone === "#f2c14e"
      ? "#1f6e3a"
      : tone === "#ff9a8a" || tone === "#d42a1f"
        ? "#a8322a"
        : tone === "#4aa8cc"
          ? "#1f5f7a"
          : "#161c2e";
  uiStore.setState({ toast: { title, sub, ink, id: Date.now() + Math.random() } });
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => uiStore.setState({ toast: null }), 2600);
}

/** The intro shows once per browser. */
export function initIntro() {
  try {
    if (window.localStorage.getItem(INTRO_KEY) !== "1") uiStore.setState({ onboard: true });
  } catch {
    /* no storage: skip the intro */
  }
}

export function finishIntro() {
  try {
    window.localStorage.setItem(INTRO_KEY, "1");
  } catch {
    /* ignore */
  }
  uiStore.setState({ onboard: false });
}
