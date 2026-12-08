"use client";

// Screen chrome around the island (Market Day design): Paper/Live switch, purse, wallet button,
// camera buttons on the left, the red Live frame, busy and error lines, and the toast.

import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useSyncExternalStore } from "react";
import { track } from "@/analytics/product";
import { FARM_IDS } from "@/engine/types";
import { anyBusy, burstOf, focusGood, gameStore, useGameStore } from "@/store/gameStore";
import { uiStore, useUi } from "@/store/uiStore";
import { PRIVY_APP_ID, setKind, useWalletStore, walletStore } from "@/store/walletStore";
import { LOW_SOL, useBalances } from "@/wallet/balances";
import { openLoad } from "./actions";
import { PackUpAll, useOnFarms } from "./farms";
import { dark, fu, INK, CREAM, sg, short } from "./format";
import { islandRef } from "./islandRef";
import { surface } from "@/lib/surface";
import { SolanaMobileWalletAdapterWalletName } from "@solana-mobile/wallet-standard-mobile";

export { short };

export function TopBar() {
  const mode = useGameStore((s) => s.mode);
  const address = useGameStore((s) => s.walletAddress);
  const locked = useGameStore(anyBusy);
  const simulated = useGameStore((s) => Object.values(s.debug.offsets).some((o) => o));
  const openConnect = useConnect();
  const oneTap = useGameStore((s) => s.oneTap);
  const opening = useWalletStore((s) => s.kind === "privy" && (s.status === "loading" || s.status === "signingIn"));
  const sol = useBalances(oneTap ? address : null, 60_000)?.sol;
  const live = mode === "live", low = oneTap && sol != null && sol < LOW_SOL;

  const goLive = () => {
    const s = gameStore.getState();
    s.setMode("live");
    // Already warned and no wallet yet: straight to the wallet picker.
    if (!gameStore.getState().liveWarning && !address) openConnect();
  };
  const seg = (on: boolean, bg: string) => ({ background: on ? bg : "transparent", color: on ? (bg === INK ? CREAM : "#fff6e3") : INK });

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-[3] flex flex-wrap items-start justify-between gap-2.5 px-3 pb-2.5" style={{ paddingTop: "calc(10px + env(safe-area-inset-top))" }}>
      <div className="md-panel pointer-events-auto flex overflow-hidden" title={locked ? "Pack up before switching" : undefined}>
        <button
          aria-pressed={!live}
          disabled={locked && live}
          onClick={() => gameStore.getState().setMode("paper")}
          className="flex min-h-11 flex-col items-center justify-center px-3 py-1.5 leading-none disabled:cursor-not-allowed"
          style={seg(!live, INK)}
          title="Paper: practice with pretend coins"
        >
          <span className="md-label text-xs">Paper</span>
          <span className="text-[11px] opacity-80">demo</span>
        </button>
        <button
          aria-pressed={live}
          disabled={locked && !live}
          onClick={goLive}
          className="flex min-h-11 flex-col items-center justify-center px-3 py-1.5 leading-none disabled:cursor-not-allowed"
          style={seg(live, "#d42a1f")}
          title="Live: real USDC"
        >
          <span className="md-label text-xs">Live</span>
          <span className="text-[11px] opacity-80">real</span>
        </button>
      </div>

      <Purse />

      <div className="pointer-events-auto flex items-center gap-2">
        {simulated && <span className="md-label bg-fuchsia-700 px-2 py-1 text-[11px] text-white">Simulated price</span>}
        <button
          onClick={() => (oneTap ? walletStore.setState({ step: "menu" }) : address ? uiStore.getState().open("wallet") : openConnect())}
          title={low ? "Solana needs a little SOL for every action" : undefined}
          className="flex min-h-[50px] items-center gap-2 py-1 pl-1.5 pr-3 text-[#fff6e3]"
          style={{ background: address ? INK : "#c88176", border: "3px solid #161c2e", boxShadow: "3px 3px 0 rgba(0,0,0,.35)" }}
        >
          {oneTap ? (
            <span className="flex h-7 w-7 flex-none items-center justify-center bg-[#f2c14e] text-base text-[#161c2e]">⚡</span>
          ) : (
            <span className="h-7 w-7 flex-none" style={{ background: address ? "#4f8fd6" : "#fff6e3", border: "3px solid #fff6e3" }} />
          )}
          <span className="flex flex-col items-start leading-tight">
            <span className="text-[15px] font-bold">{address ? short(address) : opening ? "Opening…" : "Connect"}</span>
            <span className="text-[11px]" style={low ? { color: "#f2c14e", fontWeight: 700 } : { opacity: 0.75 }}>
              {low ? "Fee SOL is low" : oneTap ? "One-tap on" : address ? "Solana wallet" : "wallet"}
            </span>
          </span>
        </button>
      </div>
    </div>
  );
}

/** Both balances and Load coins. On phones: a floating coin button until it is tapped. */
function Purse() {
  const engine = useGameStore((s) => s.engine);
  const trapCoins = useGameStore((s) => FARM_IDS.reduce((n, id) => n + (s.farms[id].engine?.trap?.collateralUsdc ?? 0), 0));
  const waiting = useGameStore((s) => s.mode === "live" && !s.walletAddress);
  const open = useUi((s) => s.purse);
  const details = useUi((s) => s.expanded);
  const narrow = useNarrow();
  const on = useOnFarms();
  const toggle = () => uiStore.setState({ purse: !open });
  if (!engine)
    return (
      <div className="md-panel order-3 flex-[1_1_100%] px-3 py-3 text-sm font-semibold text-[#a8322a] min-[720px]:order-none min-[720px]:flex-[0_1_auto]">
        {waiting ? "Connect a wallet to trade with real USDC." : "Loading the market…"}
      </div>
    );
  if (narrow && details && engine.position) return null; // the trade details need the room
  if (narrow && !open)
    return (
      <div className="order-3 flex flex-[1_1_100%] justify-end">
        <button onClick={toggle} aria-expanded={false} aria-label="Show my coins" className="md-btn-gold pointer-events-auto flex h-14 w-14 items-center justify-center !rounded-full">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small pixel sprite the island has already loaded */}
          <img src="/assets/ts/G.webp" alt="" className="pointer-events-none h-12 w-12 scale-[2.1]" style={{ imageRendering: "pixelated" }} />
        </button>
      </div>
    );
  // Coins kept aside by traps that have not sprung: not in "at market", shown under it.
  const reserved = trapCoins;
  const figure = "whitespace-nowrap text-base font-bold leading-tight min-[720px]:text-lg";
  const unit = "text-[11px] font-medium min-[720px]:text-[12px]";
  const balance = (dir: "in" | "out", name: string, usdc: number, term: string) => (
    <button className="flex min-w-0 flex-col items-start text-left" onClick={() => openLoad(dir)}>
      <span className="md-label whitespace-nowrap text-[10px] text-[#5b4a36] min-[720px]:text-[11px]">{name}</span>
      <span className={figure}>
        {fu(usdc)} <span className={unit}>USDC</span>
      </span>
      <span className="text-[12px] leading-tight text-[#5f5140]">{term}</span>
    </button>
  );
  return (
    <div className="md-panel pointer-events-auto order-3 flex min-w-0 flex-[1_1_100%] flex-wrap items-center justify-between gap-x-3 gap-y-2 p-2 pl-3 min-[720px]:order-none min-[720px]:flex-[0_1_auto] min-[720px]:flex-nowrap min-[720px]:py-1 min-[720px]:pr-1">
      <div className="flex min-w-0 gap-2 min-[720px]:gap-4">
        {balance("out", "Coins at home", engine.walletUsdc, "wallet")}
        <div className="w-[3px] bg-[#161c2e] opacity-15" />
        {balance("in", "Coins at market", engine.marketUsdc, reserved > 0 ? `${fu(reserved)} reserved for traps` : "trading balance")}
        <div className="w-[3px] bg-[#161c2e] opacity-15" />
        <button className="flex min-w-0 flex-col items-start text-left" onClick={() => uiStore.getState().open("shop")}>
          <span className="md-label whitespace-nowrap text-[10px] text-[#5b4a36] min-[720px]:text-[11px]">Coins on farms</span>
          <span className={figure}>
            {fu(on.coins)} <span className={unit}>USDC</span>
          </span>
          {/* Phones: the net and the count on two lines, so the row fits. */}
          <span className="flex flex-col text-[12px] font-semibold leading-tight min-[720px]:flex-row min-[720px]:gap-1 min-[720px]:whitespace-nowrap" style={{ color: on.n ? dark(on.net) : "#5f5140" }}>
            {on.n ? (
              <>
                <span className="whitespace-nowrap">{sg(on.net)} net</span>
                <span className="whitespace-nowrap">
                  <span className="hidden min-[720px]:inline">· </span>
                  {on.n} working
                </span>
              </>
            ) : (
              "none working"
            )}
          </span>
        </button>
      </div>
      {narrow && (
        <button onClick={toggle} aria-expanded aria-label="Hide my coins" className="md-btn flex h-11 w-11 flex-none items-center justify-center">
          <Chevron up />
        </button>
      )}
      <button
        className="md-btn-gold flex min-h-11 flex-[1_1_100%] flex-col items-center justify-center px-3 py-1 leading-tight min-[720px]:flex-none"
        disabled={!!engine.busy || (engine.mode === "live" && !engine.ready)}
        onClick={() => openLoad("in")}
      >
        <span className="text-[15px] font-bold">Load coins</span>
        <span className="text-[11px]">deposit</span>
      </button>
      <PackUpAll className="flex min-h-11 flex-[1_1_100%] flex-col items-center justify-center px-3 py-1 leading-tight min-[720px]:flex-none" />
    </div>
  );
}

export const Chevron = ({ up }: { up?: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden className={up ? "rotate-180" : ""}>
    <path d="M2 5l6 6 6-6" />
  </svg>
);

export function CameraButtons() {
  const b = "md-btn flex h-11 w-11 items-center justify-center text-2xl font-bold leading-none";
  return (
    <div className="absolute left-3 top-1/2 z-[2] flex -translate-y-1/2 flex-col gap-2">
      <button className={b} title="Zoom in (+)" onClick={() => islandRef.current?.zoomBy(1.35)}>
        +
      </button>
      <button className={b} title="Zoom out (−)" onClick={() => islandRef.current?.zoomBy(1 / 1.35)}>
        −
      </button>
      <button className={b} title="Show whole market (0)" onClick={() => islandRef.current?.fitView(true)}>
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#161c2e" strokeWidth="3">
          <path d="M2 7V2h5M13 2h5v5M18 13v5h-5M7 18H2v-5" />
        </svg>
      </button>
      <button className={`${b} text-[22px]`} title="Rotate left (Q)" onClick={() => islandRef.current?.rotBy(-0.35)}>
        ⟲
      </button>
      <button className={`${b} text-[22px]`} title="Rotate right (E)" onClick={() => islandRef.current?.rotBy(0.35)}>
        ⟳
      </button>
      <button className="md-panel h-11 w-11 cursor-pointer text-[11px] font-bold" title="The Chief's news" onClick={() => uiStore.getState().open("news")}>
        News
      </button>
      <Link href="/world" className={`${b} !text-[10px] leading-tight`} title="Set sail: real traders' boats on the open sea">
        Set sail
      </Link>
      <button className={`${b} text-xl`} title="How it works" onClick={() => uiStore.getState().open("help")}>
        ?
      </button>
    </div>
  );
}

export function LiveFrame() {
  const live = useGameStore((s) => s.mode === "live");
  return live ? <div className="pointer-events-none absolute inset-0 z-[6]" style={{ border: "5px solid #d42a1f" }} aria-hidden /> : null;
}

/** Messages sit under the top bar, and on phones under the coins panel while it is open. */
function useMessageTop() {
  const narrow = useNarrow(), purse = useUi((u) => u.purse);
  return narrow ? (purse ? 212 : 132) : 80;
}

/** Wallet or chain working, and plain-language errors from the engine. */
export function StatusLines() {
  const busy = useGameStore((s) => Object.values(s.farms).find((f) => f.engine?.busy)?.engine?.busy ?? null);
  const error = useGameStore((s) => s.engine?.error ?? Object.values(s.farms).find((f) => f.engine?.error)?.engine?.error ?? null);
  const atGate = useGameStore((s) => Object.values(s.farms).some((f) => f.opening || f.engine?.busy === "Filling your order" || f.engine?.busy === "Packing up"));
  const top = useMessageTop();
  return (
    <>
      {busy && (
        <div role="status" className="md-panel absolute left-1/2 z-[7] max-w-[90vw] -translate-x-1/2 px-4 py-2 text-center text-sm font-semibold" style={{ top }}>
          {atGate ? (
            <span className="flex items-center justify-center gap-2">
              <span className="md-label bg-[#f2c14e] px-1.5 py-px text-[11px] text-[#161c2e]" style={{ border: "2px solid #161c2e" }}>
                TOLL
              </span>
              Crew waiting at the toll gate · {busy}…
            </span>
          ) : (
            <>{busy}…</>
          )}
        </div>
      )}
      {error && (
        <div
          className="absolute left-1/2 z-[7] flex max-w-[90vw] -translate-x-1/2 items-center gap-3 px-4 py-2 text-sm text-[#fff6e3]"
          style={{ top: busy ? top + 52 : top, background: "#a8322a", border: "3px solid #161c2e", borderRadius: 12 }}
        >
          <span>{error}</span>
          <button className="font-bold opacity-80 hover:opacity-100" onClick={gameStore.getState().dismissError} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
    </>
  );
}

/** "Stampede: gold up 0.9% in a minute". Green when it helps the open farm, red when it hurts. */
export function StampedeBanner() {
  const good = useGameStore(focusGood);
  const burst = useGameStore((s) => (good ? burstOf(s, good) : null));
  const side = useGameStore((s) => s.engine?.position?.side);
  const top = useMessageTop() + 58;
  const covered = useUi((s) => s.expanded);
  const narrow = useNarrow();
  if (!good || !burst || (narrow && covered && side)) return null; // phones: the open trade details are there
  const helps = side && (side === "long") === (burst.direction === "up");
  return (
    <div
      role="status"
      className="pointer-events-none absolute left-1/2 z-[6] w-max max-w-[90vw] -translate-x-1/2 px-4 py-2 text-center text-base font-bold text-[#fff6e3]"
      style={{ top, border: "3px solid #161c2e", background: !side ? "#161c2e" : helps ? "#1f6e3a" : "#a8322a" }}
    >
      Stampede: {good} {burst.direction} {(burst.movePct * 100).toFixed(1)}% in a minute
    </div>
  );
}

export function ToastLine() {
  const t = useUi((s) => s.toast);
  const sheet = useUi((s) => s.sheet);
  const wide = !useNarrow(), top = useMessageTop();
  if (!t) return null;
  return (
    <div
      key={t.id}
      className="md-panel pointer-events-none absolute z-[7] flex w-max max-w-[calc(100%-24px)] -translate-x-1/2 flex-col items-center px-3.5 py-2 text-center"
      style={{ left: wide && sheet ? "calc((100% - 400px) / 2)" : "50%", top }}
    >
      <span className="text-xl font-bold" style={{ color: t.ink }}>
        {t.title}
      </span>
      <span className="text-[13px]">{t.sub}</span>
    </div>
  );
}

/** Solana Mobile's name for Mobile Wallet Adapter in the UI (MWA UX guidelines). */
export const INSTALLED_WALLET = "Use Installed Wallet";
export const onSeeker = () => surface() === "seeker";

/**
 * Opens the player's wallet. In the Seeker app it goes straight to the phone's wallet through Mobile Wallet Adapter,
 * selecting it and connecting in the same tap: Android lets a wallet open only from a tap, and the MWA guidelines ask
 * for no wallet list. Elsewhere it shows the wallet list.
 */
export function useOpenWallet() {
  const { setVisible } = useWalletModal();
  const { wallets, select } = useWallet();
  return () => {
    const mwa = onSeeker() ? wallets.find((w) => w.adapter.name === SolanaMobileWalletAdapterWalletName) : undefined;
    if (!mwa) return setVisible(true);
    select(mwa.adapter.name);
    if (!mwa.adapter.connected && !mwa.adapter.connecting) void mwa.adapter.connect().catch((e: Error) => console.warn("wallet:", e.name, e.message));
  };
}

/** Connect: the choice between an own wallet and Privy, or straight to the wallet when Privy is not set up. */
export function useConnect() {
  const open = useOpenWallet();
  return () => {
    track("connect_shown");
    if (PRIVY_APP_ID) walletStore.setState({ step: "choose" });
    else open();
  };
}

/** Use a wallet app or extension: the one already connected, or open it. */
export function useOwnWallet() {
  const open = useOpenWallet();
  const { publicKey } = useWallet();
  return () => {
    setKind("external");
    walletStore.setState({ step: null });
    if (!publicKey) open();
  };
}

/** Disconnects the wallet app, for the wallet sheet. */
export function useDisconnect() {
  const { disconnect } = useWallet();
  return () => {
    void disconnect();
    gameStore.getState().setMode("paper");
    uiStore.getState().close();
  };
}

const subscribeResize = (cb: () => void) => {
  window.addEventListener("resize", cb);
  return () => window.removeEventListener("resize", cb);
};

/** Phone layout: narrower than 720 px. */
export const useNarrow = () =>
  useSyncExternalStore(
    subscribeResize,
    () => window.innerWidth < 720,
    () => false,
  );
