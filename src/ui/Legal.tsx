// The plain pages: terms, privacy and support (SPEC-STORE.md). Readable text, no game chrome, reachable without a wallet.
import Link from "next/link";
import type { ReactNode } from "react";
import { LEGAL_UPDATED, SUPPORT_EMAIL, SUPPORT_TELEGRAM } from "@/lib/site";

export const Mail = ({ subject }: { subject?: string }) => (
  <a className="font-semibold text-[#1f5f7a] underline" href={`mailto:${SUPPORT_EMAIL}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`}>
    {SUPPORT_EMAIL}
  </a>
);

export const Telegram = () => (
  <a className="font-semibold text-[#1f5f7a] underline" href={`https://t.me/${SUPPORT_TELEGRAM}`} target="_blank" rel="noopener noreferrer">
    @{SUPPORT_TELEGRAM}
  </a>
);

export function LegalPage({ title, intro, children, dated = true }: { title: string; intro: ReactNode; children: ReactNode; dated?: boolean }) {
  return (
    <main className="min-h-dvh bg-[#fbf6ea] px-5 pb-16 text-[#161c2e]" style={{ paddingTop: "calc(20px + env(safe-area-inset-top))" }}>
      <div className="mx-auto flex max-w-2xl flex-col gap-6">
        <nav className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[15px]">
          <Link href="/" className="inline-flex min-h-11 items-center rounded-md bg-[#161c2e] px-4 font-semibold text-[#fff6e3]">
            ← Back to the game
          </Link>
          <Link href="/terms" className="inline-flex min-h-11 items-center underline">Terms</Link>
          <Link href="/privacy" className="inline-flex min-h-11 items-center underline">Privacy</Link>
          <Link href="/support" className="inline-flex min-h-11 items-center underline">Support</Link>
        </nav>
        <header className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold">{title}</h1>
          {dated && <p className="text-sm text-[#5b4a36]">Last updated {LEGAL_UPDATED}</p>}
          <div className="text-[17px] leading-relaxed">{intro}</div>
        </header>
        <div className="flex flex-col gap-7 text-base leading-relaxed">{children}</div>
      </div>
    </main>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="text-xl font-bold">{title}</h2>
      {children}
    </section>
  );
}

export const List = ({ items }: { items: ReactNode[] }) => (
  <ul className="flex list-disc flex-col gap-1.5 pl-5">
    {items.map((x, i) => (
      <li key={i}>{x}</li>
    ))}
  </ul>
);
