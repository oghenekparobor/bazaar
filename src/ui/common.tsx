// Small shared UI bits for the HUD and panels.

export function Panel({ children }: { children: React.ReactNode }) {
  return (
    <aside className="absolute right-4 top-20 w-80 rounded-lg border border-stone-300 bg-amber-50/95 p-4 text-stone-900 shadow-lg">
      {children}
    </aside>
  );
}

/** Coins (USDC), two decimals. */
export const money = (x: number) =>
  `${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC`;

/** Signed coins, e.g. "+12.30 USDC" / "−4.00 USDC". */
export const signedMoney = (x: number) => {
  const sign = x > 0.005 ? "+" : x < -0.005 ? "−" : "";
  return `${sign}${money(Math.abs(x))}`;
};

/** A price in dollars with sensible precision. */
export const price = (x: number) =>
  `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: x < 10 ? 4 : 2 })}`;
