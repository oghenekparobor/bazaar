"use client";

// Spike B: prove the live Phoenix path from a browser wallet.
// Connect, Register, Deposit, Open, Close, Withdraw. Each button prints its tx signature.
// Throwaway page: the real engine is built in step 12 (src/engine/phoenixEngine.ts).

import { useMemo, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { VersionedTransaction } from "@solana/web3.js";
import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createSolanaRpc,
  createTransactionMessage,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Instruction,
  type Signature,
} from "@solana/kit";
import {
  buildCancelConditionalOrderIx,
  buildTakeProfitStopLossTriggerOrders,
  createPhoenixClient,
  decodeConditionalOrderCollection,
  OrderFlags,
  priceUsdToTicksWithMarketParams,
  Side,
  symbol,
  type Authority,
  type MarketAddress,
  type RegisterIxInstruction,
} from "@ellipsis-labs/rise";
import { RPC_URL } from "@/ui/WalletProviders";

const API_URL = process.env.NEXT_PUBLIC_PHOENIX_API_URL ?? "https://perp-api.phoenix.trade";
const SOL = symbol("SOL");

type Log = { at: string; text: string; kind: "info" | "ok" | "err" };

const toKitIx = (ix: RegisterIxInstruction): Instruction => ({
  programAddress: address(ix.programId),
  accounts: ix.keys.map((k) => ({
    address: address(k.pubkey),
    role: k.isSigner
      ? k.isWritable
        ? AccountRole.WRITABLE_SIGNER
        : AccountRole.READONLY_SIGNER
      : k.isWritable
        ? AccountRole.WRITABLE
        : AccountRole.READONLY,
  })),
  data: Uint8Array.from(ix.data),
});

const bytesToBase64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));

type Rpc = ReturnType<typeof createSolanaRpc>;

/** Poll until confirmed, or throw on chain error / 60 s timeout. Outside the component: not render code. */
async function confirmSignature(rpc: Rpc, sig: string) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const { value } = await rpc.getSignatureStatuses([sig as Signature]).send();
    const st = value[0];
    if (st?.err) throw new Error(`Transaction failed on chain: ${JSON.stringify(st.err, (_, v) => (typeof v === "bigint" ? v.toString() : v))}`);
    if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Not confirmed after 60 s: ${sig}`);
}

export function LiveSpike() {
  const wallet = useWallet();
  const client = useMemo(() => createPhoenixClient({ apiUrl: API_URL, rpcUrl: RPC_URL }), []);
  const rpc = useMemo(() => createSolanaRpc(RPC_URL), []);
  const [logs, setLogs] = useState<Log[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [openSize, setOpenSize] = useState("0.05");
  const [depositUsdc, setDepositUsdc] = useState("5");
  const [withdrawUsdc, setWithdrawUsdc] = useState("5");
  const [snapshot, setSnapshot] = useState<string>("");
  const [positionSize, setPositionSize] = useState<string | null>(null);
  const [stopPct, setStopPct] = useState("3");
  const [tpPct, setTpPct] = useState("3");

  const log = (text: string, kind: Log["kind"] = "info") =>
    setLogs((l) => [{ at: new Date().toLocaleTimeString(), text, kind }, ...l]);

  const authority = (): Authority => {
    if (!wallet.publicKey) throw new Error("Connect a wallet first");
    return address(wallet.publicKey.toBase58()) as Authority;
  };

  /** Build a v0 tx with the wallet as fee payer, have the wallet sign it, return base64 wire bytes. */
  const signWithWallet = async (ixs: readonly Instruction[]): Promise<string> => {
    if (!wallet.signTransaction) throw new Error("This wallet cannot sign transactions");
    const payer = authority();
    const { value: bh } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (tx) => setTransactionMessageFeePayer(payer, tx),
      (tx) => setTransactionMessageLifetimeUsingBlockhash(bh, tx),
      (tx) => appendTransactionMessageInstructions(ixs, tx),
    );
    const unsigned = getTransactionEncoder().encode(compileTransaction(message));
    log(`Asking wallet to approve (${ixs.length} instruction${ixs.length > 1 ? "s" : ""}, ${unsigned.length} bytes)…`);
    const signed = await wallet.signTransaction(VersionedTransaction.deserialize(new Uint8Array(unsigned)));
    return bytesToBase64(signed.serialize());
  };

  const confirm = (sig: string) => confirmSignature(rpc, sig);

  const sendAndConfirm = async (ixs: readonly Instruction[]) => {
    const wire = await signWithWallet(ixs);
    const sig = await rpc
      .sendTransaction(wire as Parameters<typeof rpc.sendTransaction>[0], {
        encoding: "base64",
        preflightCommitment: "confirmed",
      })
      .send();
    log(`Sent ${sig}, waiting for confirmation…`);
    await confirm(sig);
    return sig;
  };

  const run = (name: string, fn: () => Promise<string | void>) => async () => {
    setBusy(name);
    log(`▶ ${name}`);
    try {
      const sig = await fn();
      if (sig) log(`✔ ${name} confirmed: ${sig}  https://solscan.io/tx/${sig}`, "ok");
      else log(`✔ ${name} done`, "ok");
    } catch (e) {
      const err = e as Error & { context?: unknown; cause?: unknown; logs?: unknown };
      const extra = [err.context, err.cause, err.logs]
        .filter(Boolean)
        .map((x) => {
          try {
            return JSON.stringify(x, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2);
          } catch {
            return String(x);
          }
        })
        .join("\n");
      log(`✖ ${name}: ${err.message}${extra ? "\n" + extra : ""}`, "err");
      console.error(name, e);
    } finally {
      setBusy(null);
    }
  };

  const readState = run("Read trader state", async () => {
    const pk = authority();
    const [snap, invite, market] = await Promise.all([
      client.api.traders().getTraderStateSnapshot(pk, { traderPdaIndex: 0 }),
      fetch(`${API_URL}/v1/invite/check/${pk}`).then((r) => r.text()),
      fetch(`${API_URL}/v1/view/exchange/market/SOL`).then((r) => r.json()),
    ]);
    const subs = snap.snapshot.subaccounts ?? [];
    const pos = subs[0]?.positions?.find((p) => p.symbol === "SOL");
    setPositionSize(pos?.basePositionUnits ?? null);
    log(
      `Trader accounts: ${subs.length === 0 ? "none (needs Register)" : subs.length} · collateral: ${subs[0]?.collateral ?? "-"} · SOL position units: ${pos?.basePositionUnits ?? "none"} · liq price: ${subs[0]?.margin?.positions?.SOL?.liquidationPrice?.ui ?? "-"}`,
    );
    const { value: lamports } = await rpc.getBalance(pk).send();
    log(`Wallet SOL: ${(Number(lamports) / 1e9).toFixed(4)}`);
    const withdrawable = subs[0]?.margin?.withdrawableQuoteCollateral;
    if (withdrawable) {
      // Floor to 6 decimals so we never ask for more than is there.
      const amount = Math.floor(parseFloat(withdrawable.ui.replace(/,/g, "")) * 1_000_000) / 1_000_000;
      log(`Withdrawable: ${withdrawable.ui} USDC (raw ${withdrawable.value}, decimals ${withdrawable.decimals}) → Withdraw box set to ${amount}`);
      setWithdrawUsdc(String(amount));
    }
    log(`Invite check: ${invite}`);
    log(`SOL market: baseLotsDecimals=${market.baseLotsDecimals} tickSize=${market.tickSize} isolatedOnly=${market.isolatedOnly} maxLev=${market.leverageTiers?.[0]?.maxLeverage}`);
    setSnapshot(JSON.stringify(snap, null, 2));
  });

  const register = run("Register", async () => {
    const pk = authority();
    // maxPositions 32 = smallest trader account (less rent). Bazaar holds one position at a time.
    const built = await client.api.exchange().buildRegisterIxs({ traderAuthority: pk, txFeePayer: pk, maxPositions: 32 });
    log(`Register ixs: ${built.instructions.length}, traderPda ${built.traderPda}, includeRegisterTrader=${built.includeRegisterTrader}`);
    const wire = await signWithWallet(built.instructions.map(toKitIx));
    const sent = await client.api.exchange().sendRegisterIxs({
      transaction: wire,
      traderAuthority: pk,
      txFeePayer: pk,
      maxPositions: built.maxPositions,
      traderPdaIndex: 0,
      traderSubaccountIndex: 0,
    });
    log(`Phoenix submitted ${sent.signature}, waiting for confirmation…`);
    await confirm(sent.signature);
    return sent.signature;
  });

  const deposit = run("Deposit", async () => {
    const amount = BigInt(Math.round(Number(depositUsdc) * 1_000_000));
    const { instructions } = await client.ixs.buildDepositIxs({ authority: authority(), amount });
    return sendAndConfirm(instructions);
  });

  const open = run("Open SOL long", async () => {
    const orderPacket = await client.orderPackets.buildMarketOrderPacket({ symbol: "SOL", side: Side.Bid, baseUnits: openSize });
    const ix = await client.ixs.buildPlaceMarketOrder({ authority: authority(), symbol: SOL, orderPacket });
    return sendAndConfirm([ix]);
  });

  const close = run("Close SOL long", async () => {
    const size = positionSize ?? openSize;
    log(`Closing ${size} SOL (reduce-only). Press "Read trader state" first to use the exact position size.`);
    const orderPacket = await client.orderPackets.buildMarketOrderPacket({
      symbol: "SOL",
      side: Side.Ask,
      baseUnits: size.replace(/^-/, ""),
      orderFlags: OrderFlags.ReduceOnly,
    });
    const ix = await client.ixs.buildPlaceMarketOrder({ authority: authority(), symbol: SOL, orderPacket });
    return sendAndConfirm([ix]);
  });

  const withdraw = run("Withdraw", async () => {
    const amount = BigInt(Math.round(Number(withdrawUsdc) * 1_000_000));
    const { instructions } = await client.ixs.buildWithdrawIxs({ authority: authority(), amount });
    return sendAndConfirm(instructions);
  });

  // --- Spike C: stop loss and bell as on-exchange conditional (trigger) orders ---

  const conditionalAccounts = async () => {
    const traderAccount = await client.pda.getTraderAddress({ authority: authority(), traderPdaIndex: 0, subaccountIndex: 0 });
    const conditional = await client.pda.getConditionalOrdersAddress({ traderAccount });
    const { value } = await rpc.getAccountInfo(conditional, { encoding: "base64" }).send();
    return { traderAccount, conditional, exists: value != null, data: value?.data?.[0] };
  };

  const setTpSl = run("Set stop loss + bell (SL/TP)", async () => {
    const [market, markRes] = await Promise.all([
      fetch(`${API_URL}/v1/view/exchange/market/SOL`).then((r) => r.json()),
      fetch(`${API_URL}/v1/market/SOL/mark-price`).then((r) => r.json()),
    ]);
    const mark: number = markRes.markPrice.price;
    const params = { tickSize: market.tickSize, baseLotsDecimals: market.baseLotsDecimals };
    const stop = mark * (1 - Number(stopPct) / 100);
    const tp = mark * (1 + Number(tpPct) / 100);
    log(`Mark ${mark}: stop loss (stop) at ${stop.toFixed(3)}, bell (take profit) at ${tp.toFixed(3)}`);
    const triggers = buildTakeProfitStopLossTriggerOrders({
      primarySide: Side.Bid, // the position is a long
      stopLossPrice: priceUsdToTicksWithMarketParams(stop, params),
      takeProfitPrice: priceUsdToTicksWithMarketParams(tp, params),
    });
    const acct = await conditionalAccounts();
    const ixs: Instruction[] = [];
    if (!acct.exists) {
      log(`No conditional orders account yet (${acct.conditional}): creating it in the same transaction.`);
      ixs.push(await client.ixs.buildCreateConditionalOrdersAccount({ authority: authority(), capacity: 8 }));
    }
    ixs.push(
      await client.ixs.buildPlacePositionConditionalOrder({
        authority: authority(),
        symbol: SOL,
        greaterTriggerOrder: triggers.greaterTriggerOrder,
        lessTriggerOrder: triggers.lessTriggerOrder,
        sizePercent: 100,
      }),
    );
    return sendAndConfirm(ixs);
  });

  const readConditionals = run("Read conditional orders", async () => {
    const acct = await conditionalAccounts();
    if (!acct.exists || !acct.data) return log("No conditional orders account.");
    const col = decodeConditionalOrderCollection(Uint8Array.from(atob(acct.data), (c) => c.charCodeAt(0)));
    log(`Account ${acct.conditional}: capacity ${col.header.capacity}, active indices [${col.activeOrderIndices.join(", ")}]`);
    for (const i of col.activeOrderIndices) {
      const o = col.orders[i];
      const t = (x: typeof o.greaterTriggerOrder) =>
        `${x.isActive ? "active" : "off"} trigger ${x.triggerPrice} exec ${x.executionPrice} side ${x.tradeSide} kind ${x.orderKind}`;
      log(`#${i} asset ${o.assetId} percent ${o.usePercent ? o.percent : "-"} · greater: ${t(o.greaterTriggerOrder)} · less: ${t(o.lessTriggerOrder)}`);
    }
    const snap = await client.api.traders().getTraderStateSnapshot(authority(), { traderPdaIndex: 0 });
    const pos = snap.snapshot.subaccounts?.[0]?.positions?.find((p) => p.symbol === "SOL");
    log(
      `Trader state: conditional TP ${JSON.stringify(pos?.conditionalTakeProfitTriggers ?? [])} · conditional SL ${JSON.stringify(pos?.conditionalStopLossTriggers ?? [])}`,
    );
  });

  const cancelConditionals = run("Cancel conditional orders", async () => {
    const acct = await conditionalAccounts();
    if (!acct.exists || !acct.data) return log("No conditional orders account.");
    const col = decodeConditionalOrderCollection(Uint8Array.from(atob(acct.data), (c) => c.charCodeAt(0)));
    if (col.activeOrderIndices.length === 0) return log("Nothing to cancel.");
    const market = await fetch(`${API_URL}/v1/view/exchange/market/SOL`).then((r) => r.json());
    const ixs = col.activeOrderIndices.map((i) =>
      buildCancelConditionalOrderIx({
        traderAccount: acct.traderAccount,
        traderWallet: authority(),
        orderbook: address(market.marketPubkey) as MarketAddress,
        traderConditionalOrders: acct.conditional,
        conditionalOrderIndex: i,
        disableFirst: true,
        disableSecond: true,
      }),
    );
    return sendAndConfirm(ixs);
  });

  const btn = "rounded border px-3 py-1.5 hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-zinc-800";
  const input = "w-20 rounded border bg-transparent px-2 py-1 text-right";
  const disabled = !!busy || !wallet.connected;

  return (
    <section className="mt-12">
      <h2 className="mb-1 text-lg font-bold">Spike B: live path (real USDC)</h2>
      <p className="mb-4 text-zinc-500">
        RPC: {RPC_URL.replace(/api-key=.*/, "api-key=…")} · {busy ? `busy: ${busy}` : "idle"}
      </p>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <WalletMultiButton />
        <button className={btn} disabled={disabled} onClick={readState}>Read trader state</button>
        <button className={btn} disabled={disabled} onClick={register}>Register</button>
        <span className="flex items-center gap-1">
          <button className={btn} disabled={disabled} onClick={deposit}>Deposit</button>
          <input className={input} value={depositUsdc} onChange={(e) => setDepositUsdc(e.target.value)} /> USDC
        </span>
        <span className="flex items-center gap-1">
          <button className={btn} disabled={disabled} onClick={open}>Open long</button>
          <input className={input} value={openSize} onChange={(e) => setOpenSize(e.target.value)} /> SOL
        </span>
        <button className={btn} disabled={disabled} onClick={close}>Close</button>
        <span className="flex items-center gap-1">
          <button className={btn} disabled={disabled} onClick={withdraw}>Withdraw</button>
          <input className={input} value={withdrawUsdc} onChange={(e) => setWithdrawUsdc(e.target.value)} /> USDC
        </span>
      </div>
      <h3 className="mb-2 font-bold">Spike C: stop loss and bell on the exchange</h3>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <span className="flex items-center gap-1">
          <button className={btn} disabled={disabled} onClick={setTpSl}>Set SL/TP</button>
          stop −<input className={input} value={stopPct} onChange={(e) => setStopPct(e.target.value)} />% · take profit +
          <input className={input} value={tpPct} onChange={(e) => setTpPct(e.target.value)} />%
        </span>
        <button className={btn} disabled={disabled} onClick={readConditionals}>Read conditional orders</button>
        <button className={btn} disabled={disabled} onClick={cancelConditionals}>Cancel conditional orders</button>
      </div>
      <ol className="space-y-1">
        {logs.map((l, i) => (
          <li
            key={i}
            className={`whitespace-pre-wrap break-all ${l.kind === "ok" ? "text-green-600" : l.kind === "err" ? "text-red-600" : ""}`}
          >
            <span className="text-zinc-400">{l.at} </span>
            {l.text}
          </li>
        ))}
      </ol>
      {snapshot && (
        <details className="mt-6">
          <summary className="cursor-pointer text-zinc-500">Raw trader state snapshot</summary>
          <pre className="mt-2 max-h-96 overflow-auto text-xs">{snapshot}</pre>
        </details>
      )}
    </section>
  );
}
