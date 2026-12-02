"use client";

import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import "@solana/wallet-adapter-react-ui/styles.css";
import type { ReactNode } from "react";

import { RPC_URL } from "./rpc";

export { RPC_URL };

/** Wallet errors (a failed silent reconnect, a closed popup) are not app errors: log them quietly. */
const onWalletError = (e: Error) => console.warn("wallet:", e.name, e.message);

// wallets = []: rely on Wallet Standard auto-detection (Phantom, Solflare, Backpack, Jupiter...).
export function WalletProviders({ children }: { children: ReactNode }) {
  return (
    <ConnectionProvider endpoint={RPC_URL}>
      <WalletProvider wallets={[]} autoConnect onError={onWalletError}>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
