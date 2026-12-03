const URL_ = process.env.NEXT_PUBLIC_RPC_URL || "https://api.mainnet-beta.solana.com";

/** Solana answered with an error (as opposed to not answering). */
export class RpcError extends Error {}

export async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(URL_, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(10_000),
  });
  const j = (await res.json()) as { result?: T; error?: { message: string } };
  if (j.error) throw new RpcError(j.error.message);
  if (!res.ok || j.result === undefined) throw new Error(`Solana did not answer (${method}).`);
  return j.result;
}
