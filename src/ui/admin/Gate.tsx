"use client";

// A visitor without a session sees a Connect and Sign in button, and nothing else. The rest loads after the server lets them in.

import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { WalletProviders } from "../WalletProviders";

const Dashboard = dynamic(() => import("./Dashboard"), { ssr: false });

export function Gate() {
  const [inside, setInside] = useState(false);
  useEffect(() => {
    void fetch("/api/admin/quality").then(
      (r) => r.ok && setInside(true),
      () => {},
    );
  }, []);
  if (inside) return <Dashboard onOut={() => setInside(false)} />;
  return (
    <WalletProviders>
      <SignIn onIn={() => setInside(true)} />
    </WalletProviders>
  );
}

function SignIn({ onIn }: { onIn: () => void }) {
  const { publicKey, signMessage, disconnect } = useWallet();
  const { setVisible } = useWalletModal();
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const wallet = publicKey?.toBase58();
  const signIn = async () => {
    if (!wallet || !signMessage) return setError("This wallet cannot sign messages. Use another one.");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/nonce?wallet=${wallet}`);
      if (!res.ok) throw new Error();
      const { nonce, message } = (await res.json()) as { nonce: string; message: string };
      const signature = btoa(String.fromCharCode(...(await signMessage(new TextEncoder().encode(message)))));
      const done = await fetch("/api/admin/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet, nonce, signature }) });
      if (!done.ok) throw new Error();
      onIn();
    } catch {
      setError("Sign-in did not work.");
    } finally {
      setBusy(false);
    }
  };
  const b = "min-h-11 rounded-md bg-[#161c2e] px-5 text-sm font-semibold text-white disabled:opacity-50";
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-white text-[#191919]">
      {wallet ? (
        <>
          <button className={b} disabled={busy} onClick={() => void signIn()}>
            {busy ? "Sign the message in your wallet…" : "Sign in"}
          </button>
          <button className="min-h-11 text-sm text-[#666] underline" onClick={() => void disconnect()}>
            {wallet.slice(0, 4)}…{wallet.slice(-4)} · use another wallet
          </button>
        </>
      ) : (
        <button className={b} onClick={() => setVisible(true)}>
          Connect
        </button>
      )}
      {error && (
        <p role="alert" className="text-sm text-[#a8322a]">
          {error}
        </p>
      )}
    </main>
  );
}
