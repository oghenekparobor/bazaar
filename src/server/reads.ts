// Reads of Solana and Phoenix from the server.
import "server-only";

const API = (process.env.NEXT_PUBLIC_PHOENIX_API_URL || "https://perp-api.phoenix.trade").replace(/\/$/, "");
const KEY = process.env.HELIUS_API_KEY;
const RPC = KEY ? `https://mainnet.helius-rpc.com/?api-key=${KEY}` : process.env.HELIUS_RPC_URL || process.env.NEXT_PUBLIC_RPC_URL;
export const PHOENIX_PROGRAM = "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih";
/** A read that takes longer than this has failed. */
const TIMEOUT_MS = 10_000;

export async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  if (!RPC) throw new Error("No Solana RPC is configured.");
  const res = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  // The URL holds a key: never put it in an error.
  if (!res.ok) throw new Error(`Solana RPC ${method} failed (HTTP ${res.status}).`);
  const j = (await res.json()) as { result?: T; error?: { message: string } };
  if (j.error || j.result === undefined) throw new Error(`Solana RPC ${method} failed: ${j.error?.message ?? "no result"}`);
  return j.result;
}

export async function phoenix<T>(path: string): Promise<T> {
  for (let i = 1; ; i++) {
    const res = await fetch(API + path, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.ok) return (await res.json()) as T;
    if (res.status !== 429 || i > 2) throw new Error(`Phoenix ${path.split("?")[0]} failed (HTTP ${res.status}).`);
    await new Promise((r) => setTimeout(r, i * 1000));
  }
}
