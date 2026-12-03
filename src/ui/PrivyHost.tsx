"use client";

// The Privy wallet (SPEC-TOWNHALL-PRIVY.md): loaded only for players who choose it. Signs with Privy's prompts switched off.

import { PrivyProvider, usePrivy, type PrivyClientConfig } from "@privy-io/react-auth";
import { useCreateWallet, useExportWallet, useSignTransaction, useWallets } from "@privy-io/react-auth/solana";
import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";
import { Component, useEffect, useRef, type ReactNode } from "react";
import { showToast } from "@/store/uiStore";
import { PRIVY_APP_ID, setKind, signInStarted, walletStore } from "@/store/walletStore";
import { RPC_URL } from "./rpc";

const config: PrivyClientConfig = {
  loginMethods: ["email", "google"],
  appearance: { theme: "light", accentColor: "#c2560a", walletChainType: "solana-only" },
  embeddedWallets: { showWalletUIs: false, solana: { createOnLogin: "users-without-wallets" } },
  solana: { rpcs: { "solana:mainnet": { rpc: createSolanaRpc(RPC_URL), rpcSubscriptions: createSolanaRpcSubscriptions(RPC_URL.replace(/^http/, "ws")) } } },
};

/** A wrong app id or a blocked Privy must not take the game down with it. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  componentDidCatch(e: Error) {
    console.warn("privy:", e.message);
    signInStarted(false);
    walletStore.setState({ privyOn: false, door: null, privy: null, status: "loading", step: null });
    showToast("Privy is not available", "Use your own wallet instead.", "#ff9a8a");
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export default function PrivyHost() {
  return (
    <Guard>
      <PrivyProvider appId={PRIVY_APP_ID} config={config}>
        <Bridge />
      </PrivyProvider>
    </Guard>
  );
}

function Bridge() {
  const { ready, authenticated, user, login, logout } = usePrivy();
  const { ready: walletsReady, wallets } = useWallets();
  const { signTransaction } = useSignTransaction();
  const { exportWallet } = useExportWallet();
  const { createWallet } = useCreateWallet();

  const address = user?.linkedAccounts.flatMap((a) => (a.type === "wallet" && a.chainType === "solana" && (a.walletClientType === "privy" || a.walletClientType === "privy-v2") ? [a.address] : []))[0] ?? null;
  const wallet = wallets.find((w) => w.address === address) ?? null;
  const who = user?.email?.address ?? user?.google?.email ?? null;

  // Privy's functions change on every render; the game keeps one steady signer.
  const now = useRef({ wallet, signTransaction, exportWallet, createWallet, login, logout });
  useEffect(() => {
    now.current = { wallet, signTransaction, exportWallet, createWallet, login, logout };
  });

  useEffect(() => {
    walletStore.setState({
      door: {
        login: (how) => now.current.login({ loginMethods: [how] }),
        logout: () => now.current.logout(),
        exportKey: () => now.current.exportWallet({ address: now.current.wallet!.address }),
      },
    });
    return () => walletStore.setState({ door: null, privy: null });
  }, []);

  // Signed in but no wallet appeared: Privy did not make one by itself.
  const missing = ready && authenticated && !address;
  useEffect(() => {
    if (!missing) return;
    const t = setTimeout(() => void now.current.createWallet().catch((e: Error) => console.warn("privy wallet:", e.message)), 4000);
    return () => clearTimeout(t);
  }, [missing]);

  const open = ready && authenticated && walletsReady && wallet ? wallet.address : null;
  useEffect(() => {
    if (!open) {
      walletStore.setState({ privy: null, status: !ready ? "loading" : authenticated ? "signingIn" : "signedOut" });
      return;
    }
    walletStore.setState({
      status: "ready",
      privy: {
        kind: "privy",
        address: open,
        oneTap: true,
        who,
        signTransaction: async (transaction) => {
          const { wallet: w, signTransaction: sign } = now.current;
          if (w?.address !== open) throw new Error("The Privy wallet is signed out. Sign in again.");
          return (await sign({ transaction, wallet: w, chain: "solana:mainnet", options: { uiOptions: { showWalletUIs: false } } })).signedTransaction;
        },
      },
    });
    // Just signed in: this wallet is the one to play with.
    if (walletStore.getState().step === "sign") {
      signInStarted(false);
      setKind("privy");
      walletStore.setState({ step: "fund" });
    }
  }, [open, ready, authenticated, who]);

  return null;
}
