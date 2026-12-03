"use client";

// What a wallet holds, straight from Solana: SOL for network fees, and USDC.
import { useEffect, useState } from "react";
import { rpc } from "./rpc";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
/** Under this much SOL, the next few actions may fail for lack of network fees. */
export const LOW_SOL = 0.01;

export interface Balances {
  sol: number;
  usdc: number;
}

export async function readBalances(address: string): Promise<Balances> {
  type Token = { account: { data: { parsed: { info: { tokenAmount: { uiAmount: number | null } } } } } };
  const [sol, tokens] = await Promise.all([
    rpc<{ value: number }>("getBalance", [address, { commitment: "confirmed" }]),
    rpc<{ value: Token[] }>("getTokenAccountsByOwner", [address, { mint: USDC_MINT }, { encoding: "jsonParsed", commitment: "confirmed" }]),
  ]);
  return { sol: sol.value / 1e9, usdc: tokens.value.reduce((s, t) => s + (t.account.data.parsed.info.tokenAmount.uiAmount ?? 0), 0) };
}

/** Re-read every `everyMs` while mounted. null: not known yet (a failed read keeps the last answer). */
export function useBalances(address: string | null, everyMs: number): Balances | null {
  const [got, setGot] = useState<{ address: string; b: Balances } | null>(null);
  useEffect(() => {
    if (!address) return;
    let live = true;
    const read = () => void readBalances(address).then((b) => live && setGot({ address, b }), () => {});
    read();
    const t = setInterval(read, everyMs);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [address, everyMs]);
  return got && got.address === address ? got.b : null;
}
