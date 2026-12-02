"use client";

// HUD (SPEC.md "HUD"): mode at top left, coins at home and at market top centre,
// and, while a position is open, a bottom bar with farm, side, crew size, entry, mark, profit, flood distance and Pack up.
// Live adds a red frame, the wallet button at top right, and a busy line while the wallet or chain is working.

import dynamic from "next/dynamic";
import { distanceToFloodPct } from "@/engine/math";
import { FARM_NAME, PRODUCE } from "@/game/layout";
import { crewForLeverage, crewLabel } from "@/game/mapping";
import { gameStore, useGameStore } from "@/store/gameStore";
import { money, price, signedMoney } from "./common";
import { Guards } from "./Guards";
import { ModeSwitch } from "./ModeSwitch";

// The wallet button reads browser wallets, so it renders on the client only.
const WalletMultiButton = dynamic(() => import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton), { ssr: false });

export function Hud() {
  const engine = useGameStore((s) => s.engine);
  const phase = useGameStore((s) => s.crew.phase);
  const simulated = useGameStore((s) => Object.values(s.debug.offsets).some((o) => o));
  const mode = useGameStore((s) => s.mode);
  const hasWallet = useGameStore((s) => !!s.walletAddress);
  const { packUp, dismissError, resetPaper, setLoadDialog, setWatchtower } = gameStore.getState();
  const p = engine?.position ?? null;
  const live = mode === "live";

  return (
    <>
      {live && <div className="pointer-events-none absolute inset-0 z-10 border-[6px] border-red-700" aria-hidden />}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-wrap items-start justify-between gap-2 p-2 sm:flex-nowrap sm:p-4">
        <div className="pointer-events-auto flex items-center gap-2">
          <ModeSwitch />
          {/* Phones: the watchtower is small at the screen edge, so the chart also gets a button. */}
          <button
            className="whitespace-nowrap rounded bg-white/80 px-2 py-1 text-xs text-stone-700 shadow hover:bg-white sm:hidden"
            onClick={() => setWatchtower(true)}
          >
            Chart
          </button>
          {simulated && (
            <span className="rounded-full bg-fuchsia-700 px-3 py-1 text-sm font-bold uppercase tracking-wide text-white shadow">
              Simulated price
            </span>
          )}
          {engine?.mode === "paper" && !p && (
            <button className="whitespace-nowrap rounded bg-white/80 px-2 py-1 text-xs text-stone-700 shadow hover:bg-white" onClick={resetPaper}>
              Reset paper coins
            </button>
          )}
        </div>
        {engine ? (
          <div className="pointer-events-auto order-last flex w-full items-center justify-between gap-3 rounded-lg bg-white/85 px-3 py-1.5 text-xs text-stone-800 shadow sm:order-none sm:w-auto sm:justify-start sm:gap-6 sm:px-4 sm:py-2 sm:text-sm">
            <span className="whitespace-nowrap">
              <span className="hidden min-[400px]:inline">Coins at </span>home <b>{money(engine.walletUsdc)}</b>
            </span>
            <span className="whitespace-nowrap">
              <span className="hidden min-[400px]:inline">Coins at </span>market <b>{money(engine.marketUsdc)}</b>
            </span>
            <button
              className="whitespace-nowrap rounded bg-amber-600 px-3 py-1 text-xs font-bold text-white hover:bg-amber-500 disabled:opacity-40"
              disabled={!!engine.busy || (live && !engine.ready)}
              onClick={() => setLoadDialog(true)}
            >
              Load coins
            </button>
          </div>
        ) : (
          <div className="order-last w-full rounded-lg bg-white/90 px-3 py-1.5 text-xs font-medium text-red-800 shadow sm:order-none sm:w-auto sm:px-4 sm:py-2 sm:text-sm">
            {live && !hasWallet ? "Connect a wallet to trade with real USDC." : "Loading…"}
          </div>
        )}
        <div className="pointer-events-auto flex justify-end sm:min-w-40">{live && <WalletMultiButton />}</div>
      </header>

      {engine?.busy && (
        <div className="absolute left-1/2 top-24 z-10 max-w-[90vw] -translate-x-1/2 rounded-lg bg-stone-900/90 px-4 py-2 text-center text-sm text-white shadow-lg sm:top-16" role="status">
          {engine.busy}…
        </div>
      )}

      {engine?.error && (
        <div className={`absolute left-1/2 ${engine.busy ? "top-36 sm:top-28" : "top-24 sm:top-16"} z-10 flex max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-lg bg-red-700 px-4 py-2 text-sm text-white shadow-lg`}>
          <span>{engine.error}</span>
          <button className="font-bold opacity-80 hover:opacity-100" onClick={dismissError} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}

      {engine && p && (
        <footer className="absolute inset-x-2 bottom-2 z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg bg-stone-900/90 px-3 py-2 text-sm text-stone-100 shadow-lg sm:inset-x-auto sm:bottom-4 sm:left-1/2 sm:flex-nowrap sm:justify-start sm:gap-5 sm:whitespace-nowrap sm:px-5 sm:py-3 sm:-translate-x-1/2">
          <Stat label="Farm" value={`${FARM_NAME[p.good]} · ${p.good}`} />
          <Stat label="Selling" value={p.side === "long" ? `${PRODUCE[p.good]} (long)` : "IOU pre-orders (short)"} wide />
          <Stat label="Crew" value={`${crewLabel(crewForLeverage(p.leverage))} · ${money(p.collateralUsdc)} × ${p.leverage}`} wide />
          <Stat label="Entry" value={price(p.entryPrice)} wide />
          <Stat label="Now" value={price(p.markPrice)} />
          <div className="sm:min-w-36">
            <p className="text-xs uppercase text-stone-400">Profit / loss</p>
            <p className={`text-lg font-bold sm:text-xl ${p.unrealizedPnl > 0 ? "text-green-400" : p.unrealizedPnl < 0 ? "text-red-400" : ""}`}>
              {signedMoney(p.unrealizedPnl)}
            </p>
          </div>
          <Stat label="Flood in" value={floodDistance(p.side, p.markPrice, p.liqPrice)} />
          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
          <Guards position={p} disabled={phase !== "at-farm" || !!engine.busy} />
          <button
            className="rounded bg-amber-600 px-4 py-2 font-bold text-white hover:bg-amber-500 disabled:opacity-40"
            disabled={phase !== "at-farm" || !!engine.busy}
            onClick={() => void packUp()}
          >
            Pack up
          </button>
          </div>
        </footer>
      )}
    </>
  );
}

/** `wide`: only on screens from sm up; phones keep the bar to good, now, profit, flood and the buttons. */
function Stat({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={wide ? "hidden sm:block" : undefined}>
      <p className="text-xs uppercase text-stone-400">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  );
}

const floodDistance = (side: "long" | "short", mark: number, liq: number) => {
  const d = distanceToFloodPct(side, mark, liq);
  return d == null ? "no flood" : `${d.toFixed(2)}% away`;
};
