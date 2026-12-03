"use client";

// Hands the wallet in use to the store, which builds the live engine: the connected wallet app, or the Privy wallet.

import { useWallet } from "@solana/wallet-adapter-react";
import dynamic from "next/dynamic";
import { useEffect } from "react";
import { gameStore } from "@/store/gameStore";
import { initWallet, useWalletStore } from "@/store/walletStore";
import { externalWallet } from "@/wallet/external";

const PrivyHost = dynamic(() => import("./PrivyHost"), { ssr: false });
const WalletDialog = dynamic(() => import("./market/WalletDialog"), { ssr: false });

export function WalletBridge() {
  const { publicKey, signTransaction } = useWallet();
  const address = publicKey?.toBase58() ?? null;
  const { kind, privy, privyOn, step } = useWalletStore((s) => s);
  useEffect(initWallet, []);
  useEffect(() => {
    gameStore.getState().setWallet(kind === "privy" ? privy : address && signTransaction ? externalWallet(address, signTransaction) : null);
  }, [kind, privy, address, signTransaction]);
  return (
    <>
      {privyOn && <PrivyHost />}
      {step && <WalletDialog />}
    </>
  );
}
