"use client";

// First-visit intro (Market Day design): three steps, then Paper or Connect wallet.

import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useEffect } from "react";
import { gameStore } from "@/store/gameStore";
import { finishIntro, initIntro, showToast, useUi } from "@/store/uiStore";

const STEPS = [
  ["#f2c14e", "#161c2e", "Bring coins to the market", "Load coins from home into the market chest. In Paper you start with 1,000 pretend USDC."],
  ["#d1453b", "#fff6e3", "Start a harvest at a farm", "Each farm is a real market: gold is SOL, lumber is BTC, meat is ETH. Fill crates if you think the price rises, empty crates if it falls."],
  ["#e8730c", "#161c2e", "Watch for bears", "When the price moves against you, bears come for the farm. If they reach it, it burns down (liquidation). Station bulls (stop-loss) to hold them off, and set a shield (take-profit) to keep a win. Every trade pays a toll at the gate, and rent while it runs."],
] as const;

export function Intro() {
  const open = useUi((s) => s.onboard);
  const { setVisible } = useWalletModal();
  useEffect(() => initIntro(), []);
  if (!open) return null;

  const paper = () => {
    finishIntro();
    gameStore.getState().setMode("paper");
    showToast("Paper mode", "Pretend coins on live Phoenix prices. Pick a farm to start.", "#fff6e3");
  };
  const connect = () => {
    finishIntro();
    setVisible(true);
  };

  return (
    <div className="absolute inset-0 z-[9] flex items-center justify-center overflow-y-auto p-3.5" style={{ background: "rgba(22,28,46,.6)" }}>
      <div className="md-panel m-auto w-full max-w-[520px] overflow-hidden">
        <div className="flex flex-col gap-1 bg-[#161c2e] px-[18px] pb-3.5 pt-[18px] text-[#fff6e3]">
          <span className="md-label text-[30px] leading-none">Market Day</span>
          <span className="text-[15px] text-[#c8d2e0]">Trade real crypto prices from a village of farms and one storefront.</span>
        </div>
        <div className="flex flex-col gap-3 px-[18px] py-4">
          {STEPS.map(([bg, fg, title, body], i) => (
            <div key={title} className="grid grid-cols-[36px_minmax(0,1fr)] items-start gap-3">
              <div className="md-label flex h-9 w-9 items-center justify-center border-[3px] border-[#161c2e] text-base" style={{ background: bg, color: fg }}>
                {i + 1}
              </div>
              <div className="leading-snug">
                <div className="text-[17px] font-bold">{title}</div>
                <div className="text-sm text-[#3d3326]">{body}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2.5 px-[18px] pb-[18px]">
          <button className="md-btn flex min-h-[58px] flex-col items-center justify-center leading-tight" onClick={paper}>
            <span className="text-lg font-bold">Try with paper coins</span>
            <span className="text-[12px]">pretend USDC · no wallet</span>
          </button>
          <button className="md-btn-gold flex min-h-[58px] flex-col items-center justify-center leading-tight" onClick={connect}>
            <span className="text-lg font-bold">Connect wallet</span>
            <span className="text-[12px]">for Live · real USDC</span>
          </button>
        </div>
      </div>
    </div>
  );
}
