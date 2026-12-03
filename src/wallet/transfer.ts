// Plain transfers of USDC and SOL from one wallet to another.
import {
  address as toAddress,
  appendTransactionMessageInstructions,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  getTransactionEncoder,
  isAddress,
  isOffCurveAddress,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Blockhash,
  type Instruction,
} from "@solana/kit";
import { getTransferSolInstruction } from "@solana-program/system";
import { findAssociatedTokenPda, getCreateAssociatedTokenIdempotentInstructionAsync, getTransferCheckedInstruction, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { USDC_MINT } from "./balances";
import { rpc, RpcError } from "./rpc";
import type { WalletSource } from "./types";

type Sender = Pick<WalletSource, "address" | "signTransaction">;
const SYSTEM = "11111111111111111111111111111111";
/** The network fee for one signature. */
export const FEE_SOL = 0.000005;

/** Why coins must not go to this address, as far as the text alone tells. null: it looks like a wallet. */
export function addressProblem(to: string, from: string): string | null {
  if (!isAddress(to)) return "This is not a Solana address.";
  if (to === from) return "This is the wallet you are sending from.";
  if (to === USDC_MINT || to === SYSTEM || isOffCurveAddress(to)) return "This is a program's or token's address, not a wallet. Coins sent there could be lost.";
  return null;
}

/** The same question, asked on chain too: token accounts and programs can look like wallets. */
async function checkWallet(to: string, from: string) {
  const bad = addressProblem(to, from);
  if (bad) throw new Error(bad);
  const { value } = await rpc<{ value: { owner: string } | null }>("getAccountInfo", [to, { encoding: "base64", dataSlice: { offset: 0, length: 0 }, commitment: "confirmed" }]);
  if (value && value.owner !== SYSTEM) throw new Error("This is a token account or a program, not a wallet. Use the wallet's own address.");
}

const units = (n: number, decimals: number) => BigInt(Math.round(n * 10 ** decimals));

export async function transferInstructions(from: string, to: string, usdc: number, sol: number): Promise<Instruction[]> {
  const me = createNoopSigner(toAddress(from)), you = toAddress(to), mint = toAddress(USDC_MINT), ixs: Instruction[] = [];
  if (usdc > 0) {
    const [[source], [destination]] = await Promise.all([me.address, you].map((owner) => findAssociatedTokenPda({ owner, mint, tokenProgram: TOKEN_PROGRAM_ADDRESS })));
    ixs.push(
      await getCreateAssociatedTokenIdempotentInstructionAsync({ payer: me, owner: you, mint }),
      getTransferCheckedInstruction({ source, mint, destination, authority: me, amount: units(usdc, 6), decimals: 6 }),
    );
  }
  if (sol > 0) ixs.push(getTransferSolInstruction({ source: me, destination: you, amount: units(sol, 9) }));
  return ixs;
}

/** Send, and wait until it is confirmed or can no longer happen. Returns the signature. Nothing moved if this throws, unless it says otherwise. */
export async function transfer(from: Sender, to: string, usdc: number, sol: number): Promise<string> {
  if (!(usdc > 0 || sol > 0)) throw new Error("Enter an amount first.");
  await checkWallet(to, from.address);
  const ixs = await transferInstructions(from.address, to, usdc, sol);
  const { value: bh } = await rpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [{ commitment: "confirmed" }]);
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(toAddress(from.address), m),
    (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: bh.blockhash as Blockhash, lastValidBlockHeight: BigInt(bh.lastValidBlockHeight) }, m),
    (m) => appendTransactionMessageInstructions(ixs, m),
  );
  const signed = await from.signTransaction(new Uint8Array(getTransactionEncoder().encode(compileTransaction(message))));
  const wire = btoa(Array.from(signed, (b) => String.fromCharCode(b)).join(""));
  const push = (skipPreflight: boolean) => rpc<string>("sendTransaction", [wire, { encoding: "base64", preflightCommitment: "confirmed", skipPreflight }]);
  let sig: string;
  try {
    sig = await push(false);
  } catch (e) {
    if (!(e instanceof RpcError)) throw new Error("Solana did not answer. The transfer may still go through: check your balance before trying again.");
    throw new Error(/insufficient|debit an account|0x1\b|rent/i.test(e.message) ? "Not enough coins, or not enough SOL for the network fee. Nothing was sent." : "Solana refused the transfer. Nothing was sent.");
  }
  type Status = { value: ({ err: unknown; confirmationStatus: string | null } | null)[] };
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    // Read the height first: a transfer still missing after the last valid block can never happen.
    const height = await rpc<number>("getBlockHeight", [{ commitment: "confirmed" }]).catch(() => 0);
    const st = (await rpc<Status>("getSignatureStatuses", [[sig]]).catch(() => null))?.value[0];
    if (st?.err) throw new Error("The transfer failed on Solana. Nothing was sent.");
    if (st && st.confirmationStatus !== "processed") return sig;
    if (st === null && height > bh.lastValidBlockHeight) throw new Error("The network was too busy and the transfer expired. Nothing was sent.");
    if (st === null && i % 2) void push(true).catch(() => {});
  }
  throw new Error("Not confirmed yet. The transfer may still go through: check your balance before trying again.");
}
