import { VersionedTransaction } from "@solana/web3.js";
import type { WalletSource } from "./types";

/** A wallet app or extension, through the wallet connector: one popup per action. */
export const externalWallet = (address: string, sign: (tx: VersionedTransaction) => Promise<VersionedTransaction>): WalletSource => ({
  kind: "external",
  address,
  oneTap: false,
  signTransaction: async (tx) => (await sign(VersionedTransaction.deserialize(tx))).serialize(),
});
