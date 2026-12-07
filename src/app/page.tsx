"use client";

import dynamic from "next/dynamic";
import { useEffect } from "react";
import { SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";
import { watchGame } from "@/analytics/events";
import { startGame } from "@/store/gameStore";
import { DebugNudge } from "@/ui/DebugNudge";
import { LiveWarning } from "@/ui/LiveWarning";
import { landCopyWhenReady } from "@/ui/market/actions";
import { CameraButtons, LiveFrame, StampedeBanner, StatusLines, ToastLine, TopBar } from "@/ui/market/Chrome";
import { Intro } from "@/ui/market/Intro";
import { WhatsNew } from "@/ui/market/WhatsNew";
import { IslandView } from "@/ui/market/IslandView";
import { NewsCard } from "@/ui/market/News";
import { BottomHud } from "@/ui/market/Ledger";
import { SheetHost } from "@/ui/market/Sheets";
import { useUi } from "@/store/uiStore";
import { OneTapWatch } from "@/ui/oneTapGuard";
import { Offline } from "@/ui/Offline";
import { ShellBack } from "@/ui/ShellBack";
import { Summary } from "@/ui/Summary";
import { preloadChart } from "@/ui/Chart";
import { IMGS } from "@/game/island/world";
import { WalletBridge } from "@/ui/WalletBridge";
import { Notices } from "@/ui/world/Notices";
import { WalletProviders } from "@/ui/WalletProviders";
import { Watchtower } from "@/ui/Watchtower";

const TownHall = dynamic(() => import("@/ui/market/TownHall"), { ssr: false });

export default function Home() {
  const hall = useUi((s) => s.hall);
  useEffect(() => {
    const stop = startGame(), unwatch = watchGame(), cancel = landCopyWhenReady(), chart = setTimeout(preloadChart, 4000);
    return () => {
      clearTimeout(chart);
      cancel();
      unwatch();
      stop();
    };
  }, []);

  return (
    <WalletProviders>
      {/* The island draws from these: fetch them while the code loads, not after. */}
      {IMGS.map((k) => (
        <link key={k} rel="preload" as="image" href={`/assets/ts/${k}.webp`} />
      ))}
      <WalletBridge />
      <OneTapWatch />
      <ShellBack />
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
        <StampedeBanner />
        <ToastLine />
        <StatusLines />
        <SheetHost />
        <DebugNudge />
        <Summary />
        <Watchtower />
        {hall && <TownHall />}
        <LiveWarning />
        <Notices home />
        <NewsCard />
        <Intro />
        <WhatsNew />
        <Offline />
      </main>
    </WalletProviders>
  );
}
