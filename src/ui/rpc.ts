/** Solana RPC for reads and sends. Set NEXT_PUBLIC_RPC_URL (e.g. a Helius URL, domain-restricted) in production. */
export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "https://api.mainnet-beta.solana.com";
