"use client";

import { useEffect } from "react";
import { startGame } from "@/store/gameStore";
import { DebugNudge } from "@/ui/DebugNudge";
import { GameCanvas } from "@/ui/GameCanvas";
import { Hud } from "@/ui/Hud";
import { LiveWarning } from "@/ui/LiveWarning";
import { LoadCoinsDialog } from "@/ui/LoadCoinsDialog";
import { Summary } from "@/ui/Summary";
import { TripPanel } from "@/ui/TripPanel";
import { WalletBridge } from "@/ui/WalletBridge";
import { WalletProviders } from "@/ui/WalletProviders";
import { Watchtower } from "@/ui/Watchtower";

export default function Home() {
  useEffect(() => startGame(), []);

  return (
    <WalletProviders>
      <WalletBridge />
      <main className="relative h-screen w-screen overflow-hidden bg-[#9cc46b]">
        <GameCanvas />
        <Hud />
        <TripPanel />
        <DebugNudge />
        <Summary />
        <LoadCoinsDialog />
        <Watchtower />
        <LiveWarning />
      </main>
    </WalletProviders>
  );
}
