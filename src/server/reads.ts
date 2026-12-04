// Reads of Solana and Phoenix from the server.
import "server-only";

const API = (process.env.NEXT_PUBLIC_PHOENIX_API_URL || "https://perp-api.phoenix.trade").replace(/\/$/, "");
const KEY = process.env.HELIUS_API_KEY;
const RPC = KEY ? `https://mainnet.helius-rpc.com/?api-key=${KEY}` : process.env.HELIUS_RPC_URL || process.env.NEXT_PUBLIC_RPC_URL;
export const PHOENIX_PROGRAM = "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih";
/** A read that takes longer than this has failed. */
const TIMEOUT_MS = 10_000;

/** One read, tried up to three times when it fails quickly: a busy or restarting server, or a dropped connection. `what` names it in errors: the address can hold a key. */
async function read(what: string, url: string, init?: RequestInit): Promise<Response> {
  const start = Date.now();
  for (let i = 1; ; i++) {
    const res = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null);
    if (res?.ok) return res;
    const passing = !res || res.status === 429 || res.status >= 500;
    if (!passing || i > 2 || Date.now() - start > TIMEOUT_MS / 2) throw new Error(`${what} failed (${res ? `HTTP ${res.status}` : "no answer"}).`);
    await new Promise((r) => setTimeout(r, i * 500));
  }
}

export async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  if (!RPC) throw new Error("No Solana RPC is configured.");
  const res = await read(`Solana RPC ${method}`, RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = (await res.json()) as { result?: T; error?: { message: string } };
  if (j.error || j.result === undefined) throw new Error(`Solana RPC ${method} failed: ${j.error?.message ?? "no result"}`);
  return j.result;
}

export const phoenix = async <T>(path: string): Promise<T> => (await read(`Phoenix ${path.split("?")[0]}`, API + path)).json() as Promise<T>;
