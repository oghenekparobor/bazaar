// Number formats from the Market Day design.

/** Price: "$59,604", "$1,669.5", "$72.33". */
export const fp = (p: number) =>
  p >= 1000 ? "$" + p.toLocaleString("en-US", { maximumFractionDigits: p >= 10000 ? 0 : 1 }) : "$" + (p < 0.1 ? +p.toPrecision(4) : p.toFixed(p < 10 ? 4 : 2));

/** Coins, two decimals. */
export const fu = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Signed coins: "+1.20" / "−0.40". */
export const sg = (n: number) => (n >= 0 ? "+" : "−") + fu(Math.abs(n));

/** Signed percent of a ratio: 0.0123 → "+1.23%". */
export const pc = (x: number) => (x >= 0 ? "+" : "−") + Math.abs(x * 100).toFixed(2) + "%";

/** Light colour on the dark ledger. */
export const lite = (x: number) => (x >= 0 ? "#6fe08a" : "#ff7b6b");
/** Dark colour on cream panels. */
export const dark = (x: number) => (x >= 0 ? "#1f8a47" : "#c4372b");

export const INK = "#161c2e";
export const CREAM = "#f4ead0";

/** Small amounts keep four decimals (SPEC-ADDONS.md "Small amounts"): 0.0042, 1.20. */
export const fa = (n: number) => {
  const a = Math.abs(n);
  return a >= 0.00005 && a < 0.01 ? a.toFixed(4) : fu(a);
};
/** Signed small amounts: "−0.0042", "+1.20". */
export const sgs = (n: number) => (n >= 0 ? "+" : "−") + fa(n);

/** Time left: "5h 20m", "2d 4h", "12m". */
export const dur = (ms: number) => {
  const m = Math.max(1, Math.round(ms / 60_000)), h = Math.floor(m / 60);
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : h ? `${h}h ${m % 60}m` : `${m}m`;
};

/** Wallet address, shortened: "7xKp…3fQa". */
export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
