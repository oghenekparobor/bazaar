"use client";

// Connect and the Privy wallet (SPEC-TOWNHALL-PRIVY.md): choose a wallet, sign in, put coins in, set limits, send out, leave.

import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import QRCode from "qrcode";
import { useEffect, useState, type ReactNode } from "react";
import { gameStore, useGameStore } from "@/store/gameStore";
import { showToast, uiStore } from "@/store/uiStore";
import { setKind, signInStarted, useWalletStore, walletStore } from "@/store/walletStore";
import { LOW_SOL, useBalances } from "@/wallet/balances";
import { externalWallet } from "@/wallet/external";
import { addressProblem, FEE_SOL, transfer } from "@/wallet/transfer";
import { HoldBar, setLimits, useHold, useLimits } from "../oneTapGuard";
import { openLoad } from "./actions";
import { useOwnWallet } from "./Chrome";
import { fu, short } from "./format";

const HEAD = {
  choose: ["Connect for Live", "Two ways to play with real USDC"],
  sign: ["Privy wallet", "Sign in with email or Google"],
  fund: ["Your Privy wallet", "Add USDC to trade and a little SOL for fees"],
  menu: ["Wallet", "Privy · one-tap trading"],
} as const;
const go = (step: keyof typeof HEAD | null) => walletStore.setState({ step });
const close = () => {
  signInStarted(false);
  go(null);
};

export default function WalletDialog() {
  const step = useWalletStore((s) => s.step);
  const privy = useWalletStore((s) => s.privy);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (!step) return null;
  const back = step === "sign" ? "choose" : step === "fund" ? "menu" : null;
  return (
    <div className="md fixed inset-0 z-[12] flex items-center justify-center overflow-y-auto p-3" style={{ background: "rgba(22,28,46,.6)" }}>
      <section role="dialog" aria-modal="true" aria-labelledby="wallet-title" className="md-panel m-auto w-full max-w-[560px] overflow-hidden">
        <header className="flex items-center gap-3 bg-[#161c2e] px-3.5 py-2.5 text-[#fff6e3]">
          {back && (
            <button className="md-btn h-11 w-11 flex-none text-xl font-bold text-[#161c2e]" aria-label="Back" onClick={() => go(back)}>
              ←
            </button>
          )}
          <div className="min-w-0 flex-1 leading-tight">
            <h2 id="wallet-title" className="text-[22px] font-bold">
              {HEAD[step][0]}
            </h2>
            <span className="text-xs text-[#b8c4d6]">{HEAD[step][1]}</span>
          </div>
          <button className="md-btn h-11 w-11 flex-none text-xl font-bold text-[#161c2e]" aria-label="Close" onClick={close}>
            ×
          </button>
        </header>
        <div className="flex flex-col gap-3 p-3.5">
          {step === "choose" && <Choose />}
          {step === "sign" && <SignIn />}
          {step === "fund" && (privy ? <Fund address={privy.address} /> : <Opening />)}
          {step === "menu" && (privy ? <Menu /> : <Opening />)}
        </div>
      </section>
    </div>
  );
}

const Opening = () => <p className="py-4 text-center text-sm">Opening your wallet…</p>;
const Note = ({ children }: { children: ReactNode }) => <p className="bg-[#161c2e] px-3 py-2.5 text-sm leading-snug text-[#fff6e3]">{children}</p>;

// ---------- choose ----------

const COMPARE = [
  ["Sign in with", "A wallet app or extension", "Email or Google"],
  ["Each trade", "Approve in the wallet popup", "One tap in the game"],
  ["Address", "The one you already have", "A new one, made for you"],
  ["Funding", "Already holds your coins", "You send coins to it first"],
  ["Who holds the key", "You", "You, through Privy. Export any time"],
  ["Trading records", "Its own", "Its own, separate from your other wallet"],
  ["Best for", "Funds you already keep in a wallet", "Fast play with an amount you bring"],
];

function Choose() {
  const own = useOwnWallet();
  const privy = useWalletStore((s) => s.privy);
  const [open, setOpen] = useState(false);
  const card = "flex min-h-[120px] flex-col items-start justify-center gap-1 px-3.5 py-3 text-left leading-snug";
  const usePrivyWallet = () => {
    if (!privy) return go("sign");
    setKind("privy");
    go("menu");
  };
  return (
    <>
      <div className="grid grid-cols-1 gap-2.5 min-[480px]:grid-cols-2">
        <button className={`md-btn ${card}`} onClick={own}>
          <span className="h-7 w-7 border-[3px] border-[#161c2e] bg-[#4f8fd6]" />
          <span className="text-lg font-bold">Use my own wallet</span>
          <span className="text-sm">You approve each action in your wallet.</span>
        </button>
        <button className={`md-btn-gold ${card}`} onClick={usePrivyWallet}>
          <span className="text-2xl leading-7">⚡</span>
          <span className="text-lg font-bold">Privy wallet</span>
          <span className="text-sm">For one-tap trades. Sign in with email or Google.</span>
        </button>
      </div>
      <p className="text-sm">
        Either way, your funds stay under your control, and Bazaar never holds them.{" "}
        <button className="font-semibold underline" onClick={() => (close(), uiStore.getState().open("settings"))}>
          What Bazaar records
        </button>
      </p>
      <button className="min-h-10 self-start text-sm font-semibold underline" aria-expanded={open} onClick={() => setOpen(!open)}>
        How is this different?
      </button>
      {open && (
        <table className="w-full border-[3px] border-[#161c2e] text-left text-[13px] leading-snug">
          <thead className="bg-[#161c2e] text-[#fff6e3]">
            <tr>
              <th className="p-2" />
              <th className="p-2">My own wallet</th>
              <th className="p-2">Privy wallet</th>
            </tr>
          </thead>
          <tbody>
            {COMPARE.map(([k, a, b]) => (
              <tr key={k} className="border-t-2 border-[#e6d3a6] align-top">
                <th className="p-2 font-bold">{k}</th>
                <td className="p-2">{a}</td>
                <td className="p-2">{b}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

// ---------- sign in ----------

function SignIn() {
  const status = useWalletStore((s) => s.status);
  const door = useWalletStore((s) => s.door);
  useEffect(() => walletStore.setState({ privyOn: true }), []);
  const start = (how: "email" | "google") => {
    signInStarted(true);
    door?.login(how);
  };
  const can = !!door && status === "signedOut";
  return (
    <>
      <ul className="flex list-disc flex-col gap-1.5 bg-[#161c2e] py-3 pl-8 pr-3 text-sm leading-snug text-[#fff6e3]">
        <li>This wallet is reached through your email or Google sign-in. Anyone who controls that sign-in controls the wallet.</li>
        <li>Bring only what you mean to trade with. Keep savings in your own wallet.</li>
        <li>You can export the key and leave at any time.</li>
        <li>One-tap makes trading faster. It does not make it safer.</li>
      </ul>
      <button className="md-btn-gold min-h-[52px] text-base font-bold" disabled={!can} onClick={() => start("email")}>
        Continue with email
      </button>
      <button className="md-btn min-h-[52px] text-base font-bold" disabled={!can} onClick={() => start("google")}>
        Continue with Google
      </button>
      {!can && <p className="text-center text-sm">{status === "signingIn" ? "Making your wallet…" : "Opening Privy…"}</p>}
    </>
  );
}

// ---------- put coins in ----------

function Fund({ address }: { address: string }) {
  const b = useBalances(address, 6000);
  const [qr, setQr] = useState(""), [copied, setCopied] = useState(false), [move, setMove] = useState(false);
  useEffect(() => void QRCode.toDataURL(address, { margin: 1, width: 320, color: { dark: "#161c2e", light: "#fff6e3" } }).then(setQr), [address]);
  const usdc = !!b && b.usdc > 0, sol = !!b && b.sol >= LOW_SOL, live = useGameStore((s) => s.mode === "live");
  const copy = () =>
    void navigator.clipboard.writeText(address).then(
      () => setCopied(true),
      () => showToast("Could not copy", "Select the address and copy it by hand.", "#ff9a8a"),
    );
  const play = () => {
    close();
    if (!live) gameStore.getState().setMode("live");
  };
  return (
    <>
      <div className="flex flex-col items-center gap-3 min-[480px]:flex-row">
        {/* eslint-disable-next-line @next/next/no-img-element -- drawn here, not a file */}
        {qr ? <img src={qr} alt="QR code of the wallet address" className="h-40 w-40 flex-none border-[3px] border-[#161c2e]" /> : <div className="h-40 w-40 flex-none border-[3px] border-[#161c2e]" />}
        <div className="flex min-w-0 flex-col gap-2">
          <span className="text-sm">Send USDC and SOL on the Solana network to:</span>
          <span className="select-text break-all text-base font-bold leading-snug">{address}</span>
          <button className="md-btn min-h-11 px-3 text-sm font-bold" onClick={copy}>
            {copied ? "Copied" : "Copy address"}
          </button>
        </div>
      </div>
      <ul className="flex flex-col gap-1.5 text-sm">
        {(
          [
            ["Wallet created", true],
            [`Add USDC · ${usdc ? `${fu(b.usdc)} arrived` : "waiting"}`, usdc],
            [`Add a little SOL for fees · ${b && b.sol > 0 ? `${b.sol.toFixed(3)} ${sol ? "arrived" : "is under 0.01"}` : "waiting"}`, sol],
          ] as const
        ).map(([t, ok]) => (
          <li key={t} className="flex items-center gap-2">
            <span className="flex h-6 w-6 flex-none items-center justify-center border-[3px] border-[#161c2e] text-sm font-bold" style={{ background: ok ? "#7fd88f" : "#fff6e3" }}>
              {ok ? "✓" : ""}
            </span>
            {t}
          </li>
        ))}
      </ul>
      {move ? (
        <MoveIn to={address} done={() => setMove(false)} />
      ) : (
        <button className="md-btn flex min-h-[52px] flex-col items-center justify-center leading-tight" onClick={() => setMove(true)}>
          <span className="text-base font-bold">Move from my wallet</span>
          <span className="text-[12px]">1 approval in your own wallet</span>
        </button>
      )}
      <button className="md-btn-gold min-h-[52px] text-base font-bold" onClick={play}>
        {usdc && sol ? "Start playing · one-tap on" : live ? "Done" : "Go to Live · add coins later"}
      </button>
    </>
  );
}

const num = (s: string) => (/^\d*[.,]?\d*$/.test(s.trim()) ? +s.trim().replace(",", ".") || 0 : NaN);

function Amount({ label, value, max, onChange }: { label: string; value: string; max: number | undefined; onChange: (v: string) => void }) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
      <span>
        <b>{label}</b> {max != null && <span className="text-[#5f5140]">of {max}</span>}
      </span>
      <input inputMode="decimal" autoComplete="off" placeholder="0" value={value} onChange={(e) => onChange(e.target.value)} className="min-h-11 w-full select-text border-[3px] border-[#161c2e] bg-white px-2.5 text-base" />
    </label>
  );
}

const down = (n: number, d: number) => Math.max(0, Math.floor(n * 10 ** d + 1e-6) / 10 ** d);

/** From the player's own wallet app into the Privy wallet. */
function MoveIn({ to, done }: { to: string; done: () => void }) {
  const { publicKey, signTransaction } = useWallet();
  const { setVisible } = useWalletModal();
  const from = publicKey?.toBase58() ?? null;
  const b = useBalances(from, 20_000);
  const [usdc, setUsdc] = useState(""), [sol, setSol] = useState("0.05"), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  if (!from || !signTransaction)
    return (
      <button className="md-btn min-h-[52px] text-base font-bold" onClick={() => setVisible(true)}>
        Connect the wallet to move from
      </button>
    );
  const u = num(usdc), s = num(sol), ok = u >= 0 && s >= 0 && u + s > 0 && !!b && u <= b.usdc && s <= b.sol - FEE_SOL;
  const run = () => {
    setBusy(true);
    setError(null);
    transfer(externalWallet(from, signTransaction), to, u, s).then(
      () => {
        showToast("Coins on the way", "They are now in your Privy wallet.", "#7fd88f");
        done();
      },
      (e: Error) => {
        setBusy(false);
        setError(/reject|denied|cancel/i.test(e.message) ? "You declined it in your wallet. Nothing was sent." : e.message);
      },
    );
  };
  return (
    <div className="flex flex-col gap-2.5 border-[3px] border-dashed border-[#161c2e] p-3">
      <span className="text-sm">From {short(from)}</span>
      <div className="flex gap-2.5">
        <Amount label="USDC" value={usdc} max={b ? down(b.usdc, 2) : undefined} onChange={setUsdc} />
        <Amount label="SOL" value={sol} max={b ? down(b.sol, 4) : undefined} onChange={setSol} />
      </div>
      {error && <p className="text-sm font-semibold text-[#a8322a]">{error}</p>}
      <button className="md-btn min-h-[52px] text-base font-bold" disabled={!ok || busy} onClick={run}>
        {busy ? "Approve it in your wallet…" : `Move ${fu(u || 0)} USDC and ${s || 0} SOL`}
      </button>
    </div>
  );
}

// ---------- wallet menu ----------

function Menu() {
  const privy = useWalletStore((s) => s.privy)!;
  const door = useWalletStore((s) => s.door);
  const engine = useGameStore((s) => (s.engine?.mode === "live" ? s.engine : null));
  const live = useGameStore((s) => s.mode === "live");
  const l = useLimits();
  const b = useBalances(privy.address, 15_000);
  const leave = () => {
    close();
    void door?.logout().catch(() => {});
    setKind("external");
    gameStore.getState().setMode("paper");
  };
  const pick = <K extends keyof typeof l>(k: K, name: string, now: string, sub: string, opts: readonly (readonly [number, string])[]) => (
    <div className="flex flex-col gap-1">
      <span className="flex justify-between text-sm">
        <b>{name}</b> {now}
      </span>
      <div className="grid grid-cols-3 gap-1.5">
        {opts.map(([v, t]) => (
          <button key={v} aria-pressed={l[k] === v} className="md-seg min-h-10 text-sm font-semibold" onClick={() => setLimits({ [k]: v })}>
            {t}
          </button>
        ))}
      </div>
      <span className="text-xs text-[#5f5140]">{sub}</span>
    </div>
  );
  return (
    <>
      <div className="flex items-center gap-2.5 bg-[#161c2e] p-3 text-[#fff6e3]">
        <span className="flex h-9 w-9 flex-none items-center justify-center bg-[#f2c14e] text-xl text-[#161c2e]">⚡</span>
        <span className="flex min-w-0 flex-col">
          <span className="text-lg font-bold">One-tap on · {short(privy.address)}</span>
          <span className="truncate text-xs text-[#b8c4d6]">Privy wallet{privy.who && ` · signed in as ${privy.who}`}</span>
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {(
          [
            ["Coins at home", b ? fu(b.usdc) : "…", "USDC in this wallet"],
            ["Coins at market", engine ? fu(engine.marketUsdc) : "…", live ? "on Phoenix" : "shown in Live"],
            ["Fee SOL", b ? b.sol.toFixed(4) : "…", "needed per action"],
          ] as const
        ).map(([k, v, s]) => (
          <div key={k} className="border-[3px] border-[#161c2e] p-2 leading-tight">
            <div className="md-label text-[11px] text-[#5b4a36]">{k}</div>
            <div className="text-lg font-bold">{v}</div>
            <div className="text-[12px] text-[#5f5140]">{s}</div>
          </div>
        ))}
      </div>
      {b && b.sol < LOW_SOL && <p className="border-[3px] border-[#161c2e] bg-[#f2c14e] px-3 py-2 text-sm">Fee SOL is under 0.01. Solana needs a little SOL for every action.</p>}
      <div className="grid grid-cols-2 gap-2">
        <button className="md-btn-gold min-h-[50px] text-base font-bold" onClick={() => go("fund")}>
          Add coins
        </button>
        {live ? (
          <button className="md-btn min-h-[50px] text-base font-bold" onClick={close}>
            Back to the market
          </button>
        ) : (
          <button className="md-btn min-h-[50px] text-base font-bold" onClick={() => (close(), gameStore.getState().setMode("live"))}>
            Switch to Live
          </button>
        )}
      </div>
      <section className="flex flex-col gap-3 border-[3px] border-[#161c2e] p-3">
        <h3 className="md-label text-sm">One-tap limits</h3>
        {pick("big", "Big-action limit", `${l.big} USDC`, "Bigger trades, or more than half your coins at market, need press and hold. Closing is always one tap.", [[50, "50"], [100, "100"], [250, "250"]])}
        {pick("idle", "Idle pause", `${l.idle} min`, "After this long without a tap, the next action needs press and hold.", [[15, "15 min"], [30, "30 min"], [60, "60 min"]])}
        {pick("loss", "Daily loss limit", l.loss ? `${l.loss} USDC` : "Off", "When today's loss passes this, trades need press and hold until tomorrow.", [[0, "Off"], [20, "20"], [50, "50"]])}
      </section>
      <SendOut />
      <div className="grid grid-cols-1 gap-2 min-[480px]:grid-cols-3">
        <button className="md-btn min-h-[50px] text-sm font-bold" onClick={() => void door?.exportKey().catch((e: Error) => showToast("Export did not open", e.message, "#ff9a8a"))}>
          Export my key
        </button>
        <button className="md-btn min-h-[50px] text-sm font-bold" onClick={() => go("choose")}>
          Switch wallet
        </button>
        <button className="md-btn min-h-[50px] text-sm font-bold" onClick={leave}>
          Sign out
        </button>
      </div>
      <Note>If you could lose access to this sign-in, export your key first. The game never sees your key.</Note>
    </>
  );
}

function SendOut() {
  const privy = useWalletStore((s) => s.privy)!;
  const market = useGameStore((s) => (s.engine?.mode === "live" ? s.engine.marketUsdc : 0));
  const { publicKey } = useWallet();
  const own = publicKey?.toBase58();
  const b = useBalances(privy.address, 15_000);
  const [to, setTo] = useState(""), [coin, setCoin] = useState<"USDC" | "SOL">("USDC"), [amount, setAmount] = useState("");
  const [state, setState] = useState<{ busy?: boolean; error?: string; sent?: string }>({});
  const dest = to.trim(), n = num(amount), has = b ? (coin === "USDC" ? b.usdc : b.sol - FEE_SOL) : 0, max = down(has, coin === "USDC" ? 6 : 9);
  const bad = dest ? addressProblem(dest, privy.address) : null, short_ = !!b && n > max;
  const ok = !!dest && !bad && n > 0 && !!b && !short_ && !state.busy;
  const send = () => {
    if (!ok) return;
    setState({ busy: true });
    transfer(privy, dest, coin === "USDC" ? n : 0, coin === "SOL" ? n : 0).then(
      () => {
        setState({ sent: `Sent ${n} ${coin} to ${short(dest)}.` });
        setAmount(""); // another press cannot repeat it
      },
      (e: Error) => setState({ error: e.message }),
    );
  };
  const hold = useHold(send, ok);
  return (
    <section className="flex flex-col gap-2.5 border-[3px] border-[#161c2e] p-3">
      <h3 className="md-label text-sm">Send coins out</h3>
      <input
        aria-label="Solana address to send to"
        placeholder="Solana address"
        autoComplete="off"
        spellCheck={false}
        value={to}
        onChange={(e) => (setTo(e.target.value), setState({}))}
        className="min-h-11 w-full select-text border-[3px] border-[#161c2e] bg-white px-2.5 text-sm"
      />
      {own && own !== privy.address && own !== dest && (
        <button className="min-h-9 self-start text-sm font-semibold underline" onClick={() => (setTo(own), setState({}))}>
          Use my own wallet · {short(own)}
        </button>
      )}
      {dest && !bad && (
        <p className="bg-[#161c2e] px-3 py-2 text-center text-2xl font-bold text-[#fff6e3]">
          {dest.slice(0, 6)} … {dest.slice(-6)}
        </p>
      )}
      {bad && <p className="text-sm font-semibold text-[#a8322a]">{bad}</p>}
      <div className="flex items-end gap-2">
        <Amount label={coin} value={amount} max={b ? down(has, coin === "USDC" ? 2 : 4) : undefined} onChange={(v) => (setAmount(v), setState({}))} />
        <button className="md-btn min-h-11 px-3 text-sm font-bold" disabled={!b} onClick={() => (setAmount(max.toFixed(coin === "USDC" ? 6 : 9).replace(/\.?0+$/, "")), setState({}))}>
          All
        </button>
        {(["USDC", "SOL"] as const).map((c) => (
          <button key={c} aria-pressed={coin === c} className="md-seg min-h-11 px-3 text-sm font-semibold" onClick={() => (setCoin(c), setAmount(""), setState({}))}>
            {c}
          </button>
        ))}
      </div>
      {short_ && (
        <p className="text-sm font-semibold text-[#a8322a]">
          This wallet does not hold that much.{" "}
          {coin === "USDC" && market > 0 && (
            <button className="underline" onClick={() => (close(), openLoad("out"))}>
              Take coins home from the market first
            </button>
          )}
        </p>
      )}
      {state.error && <p className="text-sm font-semibold text-[#a8322a]">{state.error}</p>}
      {state.sent && <p className="text-sm font-semibold text-[#1f6e3a]">{state.sent}</p>}
      <button type="button" {...hold.handlers} disabled={!ok} className="md-btn-red relative min-h-[54px] select-none text-base font-bold">
        {state.busy ? "Sending…" : `Press and hold to send ${n > 0 ? n : 0} ${coin}`}
        <HoldBar k={hold.progress} />
      </button>
    </section>
  );
}
