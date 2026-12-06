// The World's own state on this device: favourites, the trade being copied, notices. Not game state.
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { FarmId, Good, Side } from "@/engine/types";

/** What the trip panel compares against while copying. */
export interface CopyDraft {
  authority: string;
  good: Good;
  side: Side;
  entryPrice: number;
  liqPrice: number | null;
  stopPrice: number | null;
  takeProfitPrice: number | null;
  /** The farm the player chose in the copy dialog. The farm already on that market always wins. */
  farm?: FarmId;
}
export interface Notice {
  id: number;
  text: string;
  /** An open notice carries a Copy button; a copied trader packing up carries Pack up. */
  copy?: CopyDraft;
  packUp?: FarmId;
}
interface WorldStore {
  favourites: string[];
  /** Prefilled trip panel: cleared when the panel closes. */
  draft: CopyDraft | null;
  /** The open farm was copied from this trader. */
  copiedFrom: Pick<CopyDraft, "authority" | "good" | "side"> | null;
  notices: Notice[];
  toggleFavourite(authority: string): void;
  setCopiedFrom(c: WorldStore["copiedFrom"]): void;
  notify(n: Omit<Notice, "id">): void;
  dismiss(id: number): void;
}

const FAVS = "bazaar.favourites", COPIED = "bazaar.copiedFrom";
const read = <T,>(key: string, or: T): T => {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null") ?? or;
  } catch {
    return or;
  }
};
const write = (key: string, v: unknown) => {
  try {
    window.localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* no storage: kept until the page closes */
  }
};

let next = 1;
export const worldStore = createStore<WorldStore>()((set, get) => ({
  favourites: [],
  draft: null,
  copiedFrom: null,
  notices: [],
  toggleFavourite: (a) => {
    const has = get().favourites.includes(a), favourites = has ? get().favourites.filter((x) => x !== a) : [...get().favourites, a].slice(-40);
    write(FAVS, favourites);
    set({ favourites });
  },
  setCopiedFrom: (copiedFrom) => {
    write(COPIED, copiedFrom);
    set({ copiedFrom });
  },
  notify: (n) => {
    const id = next++;
    set({ notices: [...get().notices.slice(-2), { ...n, id }] });
    setTimeout(() => get().dismiss(id), 20_000);
  },
  dismiss: (id) => set({ notices: get().notices.filter((n) => n.id !== id) }),
}));
export const useWorld = <T,>(selector: (s: WorldStore) => T) => useStore(worldStore, selector);

/** Load what this device saved (call from an effect: storage does not exist on the server). */
export const loadWorldStore = () => worldStore.setState({ favourites: read<string[]>(FAVS, []), copiedFrom: read(COPIED, null) });
