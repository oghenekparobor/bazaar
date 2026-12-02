"use client";

// Load coins dialog (SPEC.md "Panels"): amount, Load, Take home.
// Live: coins move between the player's wallet (home) and their Phoenix account (market), one approval each.
// The first Live load also sets up the Phoenix account; one sentence says so.

import { useEffect, useState } from "react";
import { gameStore, useGameStore } from "@/store/gameStore";
import { money } from "./common";

export function LoadCoinsDialog() {
  const open = useGameStore((s) => s.loadDialog);
  const engine = useGameStore((s) => s.engine);
  const needsSetup = useGameStore((s) => s.needsSetup);
  const [amount, setAmount] = useState("");
  const busyNow = !!engine?.busy;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyNow) gameStore.getState().setLoadDialog(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busyNow]);
  if (!open || !engine) return null;
  const { loadCoins, takeCoinsHome, setLoadDialog } = gameStore.getState();
  const live = engine.mode === "live";
  const n = Number(amount);
  const valid = Number.isFinite(n) && n > 0;
  const busy = !!engine.busy;
  const run = async (fn: (x: number) => Promise<boolean>) => {
    if (await fn(n)) {
      setAmount("");
      setLoadDialog(false);
    }
  };
  const floor2 = (x: number) => Math.floor(x * 100) / 100;

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40" onClick={() => !busy && setLoadDialog(false)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="load-title"
        className="w-[calc(100vw-2rem)] max-w-sm rounded-lg bg-amber-50 p-5 text-stone-900 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-baseline justify-between">
          <h2 id="load-title" className="text-xl font-bold">
            Coins
          </h2>
          <button className="text-sm text-stone-500 hover:underline disabled:opacity-40" disabled={busy} onClick={() => setLoadDialog(false)}>
            close
          </button>
        </div>
        <dl className="mb-3 grid grid-cols-2 gap-y-1 rounded bg-white/70 p-3 text-sm">
          <dt className="text-stone-500">At home {live ? "(your wallet)" : ""}</dt>
          <dd className="text-right font-medium">{money(engine.walletUsdc)}</dd>
          <dt className="text-stone-500">At market {live ? "(Phoenix)" : ""}</dt>
          <dd className="text-right font-medium">{money(engine.marketUsdc)}</dd>
        </dl>
        <label className="mb-1 block text-xs uppercase text-stone-500" htmlFor="load-amount">
          Amount (USDC)
        </label>
        <div className="mb-2 flex gap-2">
          <input
            id="load-amount"
            inputMode="decimal"
            className="w-full rounded border border-stone-300 px-2 py-1.5"
            placeholder="0.00"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
            disabled={busy}
          />
          <button className="rounded border border-stone-300 px-2 text-xs hover:bg-stone-100" disabled={busy} onClick={() => setAmount(String(floor2(engine.walletUsdc)))}>
            all home
          </button>
          <button className="rounded border border-stone-300 px-2 text-xs hover:bg-stone-100" disabled={busy} onClick={() => setAmount(String(floor2(engine.marketUsdc)))}>
            all market
          </button>
        </div>
        {live && needsSetup && (
          <p className="mb-2 text-sm text-stone-600">
            First time only: your wallet also opens your own Phoenix trading account, so this load asks for two approvals and a small SOL fee.
          </p>
        )}
        {live && !needsSetup && <p className="mb-2 text-sm text-stone-600">Each move is one approval in your wallet and a tiny SOL network fee.</p>}
        {busy && <p className="mb-2 text-sm font-medium text-amber-700">{engine.busy}…</p>}
        <div className="flex gap-2">
          <button
            className="flex-1 rounded bg-amber-600 py-2 font-bold text-white hover:bg-amber-500 disabled:opacity-40"
            disabled={!valid || busy || n > engine.walletUsdc + 1e-9}
            onClick={() => void run(loadCoins)}
          >
            Load to market
          </button>
          <button
            className="flex-1 rounded border border-stone-400 py-2 font-bold hover:bg-stone-100 disabled:opacity-40"
            disabled={!valid || busy || n > engine.marketUsdc + 1e-9}
            onClick={() => void run(takeCoinsHome)}
          >
            Take home
          </button>
        </div>
      </div>
    </div>
  );
}
