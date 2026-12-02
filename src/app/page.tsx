"use client";

import { useEffect } from "react";
import { startGame } from "@/store/gameStore";
import { DebugNudge } from "@/ui/DebugNudge";
import { GameCanvas } from "@/ui/GameCanvas";
import { Hud } from "@/ui/Hud";
import { Summary } from "@/ui/Summary";
import { TripPanel } from "@/ui/TripPanel";

export default function Home() {
  useEffect(() => startGame(), []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#9cc46b]">
      <GameCanvas />
      <Hud />
      <TripPanel />
      <DebugNudge />
      <Summary />
    </main>
  );
}
