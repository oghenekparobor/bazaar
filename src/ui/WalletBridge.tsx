"use client";

// Hands the connected wallet (any Wallet Standard wallet) to the store, which builds the live engine.

import { useWallet } from "@solana/wallet-adapter-react";
import type { VersionedTransaction } from "@solana/web3.js";
import { useEffect } from "react";
import { gameStore } from "@/store/gameStore";

export function WalletBridge() {
  const { publicKey, signTransaction } = useWallet();
  const address = publicKey?.toBase58() ?? null;
  useEffect(() => {
    gameStore.getState().setWallet(
      address && signTransaction
        ? { address, signTransaction: (tx: VersionedTransaction) => signTransaction(tx) }
        : null,
    );
  }, [address, signTransaction]);
  return null;
}
