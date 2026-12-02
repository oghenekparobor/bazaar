"use client";

// Spike A: live mark prices from the Phoenix public API.
// Throwaway page. The real feed is built in step 5 (src/engine/priceFeed.ts).

import { useEffect, useRef, useState } from "react";
import { LiveSpike } from "./LiveSpike";
import { WalletProviders } from "@/ui/WalletProviders";

const API = process.env.NEXT_PUBLIC_PHOENIX_API_URL ?? "https://perp-api.phoenix.trade";
const WS_URL = API.replace(/^http/, "ws") + "/v1/ws";
const GOODS = ["SOL", "BTC", "ETH"] as const;
type Good = (typeof GOODS)[number];

interface Row {
  mark: number | null;
  ticks: number;
  at: number | null;
  change60s: number | null;
  maxLeverage: number | null;
}

const emptyRow = (): Row => ({ mark: null, ticks: 0, at: null, change60s: null, maxLeverage: null });

export default function SpikePage() {
  const [rows, setRows] = useState<Record<Good, Row>>({ SOL: emptyRow(), BTC: emptyRow(), ETH: emptyRow() });
  const [status, setStatus] = useState("connecting");
  const [now, setNow] = useState(0);
  const history = useRef<Record<Good, { at: number; mark: number }[]>>({ SOL: [], BTC: [], ETH: [] });

  // Max leverage per market (first leverage tier) from REST.
  useEffect(() => {
    GOODS.forEach(async (good) => {
      try {
        const res = await fetch(`${API}/v1/view/exchange/market/${good}`);
        const m = await res.json();
        const maxLeverage = m?.leverageTiers?.[0]?.maxLeverage ?? null;
        setRows((r) => ({ ...r, [good]: { ...r[good], maxLeverage } }));
      } catch {
        /* spike: leave as null */
      }
    });
  }, []);

  // Mark prices from the marketStatsV2 WebSocket channel.
  useEffect(() => {
    const ws = new WebSocket(WS_URL);
    ws.onopen = () => {
      setStatus("open");
      ws.send(
        JSON.stringify({ type: "subscribe", subscription: { channel: "marketStatsV2", symbols: [...GOODS] } }),
      );
    };
    ws.onclose = () => setStatus("closed");
    ws.onerror = () => setStatus("error");
    ws.onmessage = (e) => {
      const msg = JSON.parse(String(e.data));
      if (msg.channel !== "marketStatsV2" || !Array.isArray(msg.stats)) return;
      const at = Date.now();
      const updates: { good: Good; mark: number; change60s: number }[] = [];
      for (const s of msg.stats) {
        const good = s.symbol as Good;
        if (!GOODS.includes(good) || typeof s.markPrice !== "number") continue;
        const h = history.current[good];
        h.push({ at, mark: s.markPrice });
        while (h.length > 1 && at - h[1].at >= 60_000) h.shift();
        updates.push({ good, mark: s.markPrice, change60s: s.markPrice / h[0].mark - 1 });
      }
      if (!updates.length) return;
      setRows((prev) => {
        const next = { ...prev };
        for (const u of updates) {
          next[u.good] = { ...prev[u.good], mark: u.mark, ticks: prev[u.good].ticks + 1, at, change60s: u.change60s };
        }
        return next;
      });
    };
    return () => ws.close();
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  return (
    <main className="p-8 font-mono text-sm">
      <h1 className="mb-1 text-lg font-bold">Spike A: Phoenix mark prices</h1>
      <p className="mb-6 text-zinc-500">
        {WS_URL} · socket: {status}
      </p>
      <table className="border-collapse">
        <thead>
          <tr className="text-left text-zinc-500">
            {["Good", "Mark (USD)", "Ticks", "Last update", "Change 60 s", "Max leverage"].map((h) => (
              <th key={h} className="pr-8 pb-2 font-normal">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {GOODS.map((good) => {
            const r = rows[good];
            return (
              <tr key={good}>
                <td className="pr-8 py-1 font-bold">{good}</td>
                <td className="pr-8 py-1 text-right">{r.mark?.toLocaleString("en-US") ?? "…"}</td>
                <td className="pr-8 py-1 text-right">{r.ticks}</td>
                <td className="pr-8 py-1">{r.at ? `${((now - r.at) / 1000).toFixed(1)} s ago` : "…"}</td>
                <td className="pr-8 py-1 text-right">
                  {r.change60s == null ? "…" : `${(r.change60s * 100).toFixed(3)}%`}
                </td>
                <td className="pr-8 py-1 text-right">{r.maxLeverage ? `${r.maxLeverage}x` : "…"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <WalletProviders>
        <LiveSpike />
      </WalletProviders>
    </main>
  );
}
