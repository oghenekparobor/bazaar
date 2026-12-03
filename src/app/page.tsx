"use client";

import { useEffect } from "react";
import { SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";
import { startGame } from "@/store/gameStore";
import { DebugNudge } from "@/ui/DebugNudge";
import { LiveWarning } from "@/ui/LiveWarning";
import { CameraButtons, LiveFrame, StatusLines, ToastLine, TopBar } from "@/ui/market/Chrome";
import { Intro } from "@/ui/market/Intro";
import { IslandView } from "@/ui/market/IslandView";
import { BottomHud } from "@/ui/market/Ledger";
import { SheetHost } from "@/ui/market/Sheets";
import { Summary } from "@/ui/Summary";
import { WalletBridge } from "@/ui/WalletBridge";
import { WalletProviders } from "@/ui/WalletProviders";
import { Watchtower } from "@/ui/Watchtower";

export default function Home() {
  useEffect(() => startGame(), []);

  return (
    <WalletProviders>
      <WalletBridge />
      <main className="md relative h-dvh w-screen select-none overflow-hidden bg-[#47aba9]">
        {/* The game is a canvas: this text is for screen readers and search engines. */}
        <h1 className="sr-only">{SITE_NAME}</h1>
        <p className="sr-only">{SITE_DESCRIPTION}</p>
        <noscript>
          <p className="md-panel absolute inset-x-4 top-24 z-10 p-4 text-center">{SITE_NAME} is a browser game and needs JavaScript to run.</p>
        </noscript>
        <IslandView />
        <LiveFrame />
        <TopBar />
        <CameraButtons />
        <BottomHud />
        <ToastLine />
        <StatusLines />
        <SheetHost />
        <DebugNudge />
        <Summary />
        <Watchtower />
        <LiveWarning />
        <Intro />
      </main>
    </WalletProviders>
  );
}
