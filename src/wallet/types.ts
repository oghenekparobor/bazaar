// The one seam between trading and wallets (SPEC-TOWNHALL-PRIVY.md). The Live engine only knows this.
// It signs and never sends: the engine sends, so it can simulate first and tell a failed order from a lost one.

export type WalletKind = "external" | "privy";

export interface WalletSource {
  kind: WalletKind;
  /** base58 */
  address: string;
  /** Signs without asking the player to approve each time. */
  oneTap: boolean;
  /** An unsigned transaction in, the signed one out (wire bytes). */
  signTransaction(tx: Uint8Array): Promise<Uint8Array>;
}
