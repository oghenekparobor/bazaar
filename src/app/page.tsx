"use client";

import { useEffect } from "react";
import { startPrices } from "@/store/gameStore";
import { GameCanvas } from "@/ui/GameCanvas";
import { TripPanel } from "@/ui/TripPanel";

export default function Home() {
  useEffect(() => startPrices(), []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#9cc46b]">
      <GameCanvas />
      <TripPanel />
    </main>
  );
}
