import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, List, Mail, Section, Telegram } from "@/ui/Legal";

export const metadata: Metadata = { title: "Support", description: "Help with Bazaar: wallets, trades, the dApp Store app and your data.", alternates: { canonical: "/support" } };

export default function SupportPage() {
  return (
    <LegalPage
      dated={false}
      title="Support"
      intro={
        <p>
          Write to <Mail subject="Bazaar support" /> or message <Telegram /> on Telegram. Say what you were doing, on which device, and include your wallet address and the transaction signature if it is about a trade. Never send your
          recovery phrase or private key: nobody from Bazaar will ever ask for them.
        </p>
      }
    >
      <Section title="My wallet does not connect">
        <List
          items={[
            "In the dApp Store app, choose Mobile Wallet Adapter: it opens your phone's wallet. Approve there and you return to the game.",
            "In a browser, use a Solana wallet extension such as Phantom, Solflare or Backpack, or one-tap trading with email.",
            "Still stuck: close the app or tab fully and open it again.",
          ]}
        />
      </Section>

      <Section title="A trade looks wrong">
        <p>
          Your trades are on Phoenix, not in the game. Open your wallet&apos;s activity, or Phoenix itself, to see the true state. If the game shows something different, write with the transaction signature.
          Bazaar cannot cancel or reverse a transaction once Solana has confirmed it.
        </p>
      </Section>

      <Section title="No connection">
        <p>When your phone is offline the game says so and waits. Your trades stay on Phoenix, and stop-losses and take-profits keep working there while you are away.</p>
      </Section>

      <Section title="Delete my data">
        <p>
          Email <Mail subject="Delete my Bazaar data" /> with your wallet address. What is deleted, and what cannot be, is in the <Link className="underline" href="/privacy">privacy policy</Link>.
        </p>
      </Section>

      <Section title="The rules">
        <p>
          <Link className="underline" href="/terms">Terms of use</Link> · <Link className="underline" href="/privacy">Privacy policy</Link>
        </p>
      </Section>
    </LegalPage>
  );
}
