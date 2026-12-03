"use client";

import { useEffect } from "react";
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
