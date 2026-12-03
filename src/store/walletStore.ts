// Which kind of wallet the player uses, and the line to the Privy part of the page, which loads only when it is needed.

import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { WalletKind, WalletSource } from "@/wallet/types";

export const PRIVY_APP_ID = (process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? "").trim();

/** What Privy's own windows do. The game never sees a key or a code. */
export interface PrivyDoor {
  login(): void;
  logout(): Promise<void>;
  exportKey(): Promise<void>;
}

export interface WalletStore {
  /** Reconnects this way on the next visit. */
  kind: WalletKind;
  /** The Privy code is on the page. */
  privyOn: boolean;
  door: PrivyDoor | null;
  privy: (WalletSource & { who: string | null }) | null;
  /** signingIn: signed in, and Privy is making or opening the wallet. */
  status: "loading" | "signedOut" | "signingIn" | "ready";
  /** The wallet dialog. null: closed. */
  step: "choose" | "sign" | "fund" | "menu" | null;
}

const KIND = "bazaar.walletKind", LOGIN = "bazaar.privySignIn";
const safe = <T,>(fn: () => T): T | null => {
  try {
    return fn();
  } catch {
    return null; // no storage
  }
};

export const walletStore = createStore<WalletStore>()(() => ({ kind: "external", privyOn: false, door: null, privy: null, status: "loading", step: null }));
export const useWalletStore = <T,>(selector: (s: WalletStore) => T) => useStore(walletStore, selector);

/** On page load: a Privy player, or one whose page reloaded while they fetched the email code, gets Privy again. */
export function initWallet() {
  if (!PRIVY_APP_ID) return;
  const kind = safe(() => localStorage.getItem(KIND)) === "privy" ? "privy" : "external", back = safe(() => sessionStorage.getItem(LOGIN)) === "1";
  walletStore.setState({ kind, privyOn: kind === "privy" || back, ...(back && { step: "sign" }) });
}

export function setKind(kind: WalletKind) {
  safe(() => localStorage.setItem(KIND, kind));
  walletStore.setState({ kind });
}

/** Remembered before the sign-in starts, because a phone may reload this page while the player reads the email. */
export const signInStarted = (on: boolean) => void safe(() => (on ? sessionStorage.setItem(LOGIN, "1") : sessionStorage.removeItem(LOGIN)));
