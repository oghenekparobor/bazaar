// Small shared UI bits for the HUD and panels.

export function Panel({ children }: { children: React.ReactNode }) {
  return (
    <aside className="fixed inset-x-0 bottom-0 z-10 max-h-[55dvh] overflow-y-auto rounded-t-xl border border-stone-300 bg-amber-50/95 p-4 text-stone-900 shadow-lg sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-20 sm:max-h-[calc(100dvh-6rem)] sm:w-80 sm:rounded-lg">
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
