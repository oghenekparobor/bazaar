import type { Metadata } from "next";
import Link from "next/link";
import { MAX_BUILDER_BPS } from "@/engine/builder";
import { LegalPage, List, Mail, Section, Telegram } from "@/ui/Legal";

export const metadata: Metadata = { title: "Terms of use", description: "The terms for playing Bazaar, including the risks of Live mode.", alternates: { canonical: "/terms" } };

const maxFee = `${+(MAX_BUILDER_BPS / 100).toFixed(3)}%`;

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of use"
      intro={
        <p>
          Bazaar is a game that shows real trading on Phoenix, a perpetual futures exchange on Solana, as a pixel-art village. By using Bazaar, on the web or in the Solana dApp Store app, you agree to these terms.
          If you do not agree, do not use it.
        </p>
      }
    >
      <Section title="1. Live mode uses real money">
        <p className="rounded-md border-2 border-[#a8322a] bg-[#fff1ec] p-3 font-semibold">
          In Live mode every farm is a real, leveraged trade on Phoenix, paid with USDC from your own wallet. Prices can move fast. You can lose all the coins you load onto a farm, and a trade can be
          closed by liquidation (a burn-down) without warning.
        </p>
        <List
          items={[
            "Paper mode uses pretend coins on real prices. Nothing in Paper mode is a real trade.",
            "Leverage (the crew) makes gains and losses larger. Stop-losses (bulls) and take-profits (shields) are orders on Phoenix and may fill at a worse price than set, or not at all, in fast markets.",
            "Only trade with money you can afford to lose.",
          ]}
        />
      </Section>

      <Section title="2. Who may use Bazaar">
        <List
          items={[
            "You must be at least 18 years old.",
            "You must not use Bazaar where trading perpetual futures or using Phoenix is not allowed, or if you are subject to sanctions. Following the laws that apply to you is your responsibility.",
          ]}
        />
      </Section>

      <Section title="3. Not advice">
        <p>
          Nothing in Bazaar is financial, investment, legal or tax advice. The game&apos;s pictures, weather, news headlines, leaderboards and the open sea show information; they do not recommend a trade.
          Copying another trader&apos;s market and side does not copy their result: your entry, size and timing are different.
        </p>
      </Section>

      <Section title="4. Your wallet, your keys">
        <List
          items={[
            "Bazaar never holds your funds and never has your keys or recovery phrase. Every Live trade is signed by your own wallet, or by a Privy wallet you control if you choose one-tap trading.",
            "Transactions on Solana are final. Bazaar cannot cancel, reverse or refund them.",
            "Keep your recovery phrase safe. Bazaar will never ask for it.",
          ]}
        />
      </Section>

      <Section title="5. Fees">
        <p>
          Every Live fill pays Phoenix&apos;s exchange fee and a fee to Bazaar (the builder fee), both taken by Phoenix when the order fills. The rates are shown in the game under{" "}
          <em>What the troll collects</em>. Bazaar&apos;s fee will never be more than {maxFee} of position size, and any increase will be shown there a week before it applies. Network fees on Solana are
          paid by your wallet.
        </p>
      </Section>

      <Section title="6. Services Bazaar relies on">
        <p>
          Bazaar works on top of services it does not run, including Phoenix, the Solana network, your wallet app, Privy (email sign-in), Helius (Solana data), Vercel (hosting) and Solana Mobile (the dApp Store).
          Their own terms apply to your use of them. If one of them is slow, wrong or unavailable, Bazaar may be too, and Bazaar is not responsible for their actions.
        </p>
      </Section>

      <Section title="7. Information may be late or wrong">
        <p>
          Prices, positions, liquidation prices, fees, other traders&apos; boats and news are read from outside sources and may be delayed, incomplete or wrong. Always check a trade in your wallet before you
          approve it.
        </p>
      </Section>

      <Section title="8. Fair use">
        <p>
          Do not attack, overload or try to break into Bazaar, use it to break any law, or use automated tools to abuse its services. Bazaar may limit or block access that does.
        </p>
      </Section>

      <Section title="9. No warranty, limited liability">
        <p>
          Bazaar is provided &quot;as is&quot; and &quot;as available&quot;, without warranties of any kind. To the fullest extent the law allows, Bazaar and the people who make it are not liable for any trading
          losses, lost profits, or indirect or consequential losses arising from your use of Bazaar or of the services it relies on.
        </p>
      </Section>

      <Section title="10. Changes">
        <p>
          These terms may change. The date at the top shows the latest version, and continuing to use Bazaar after a change means you accept it. Bazaar may change or stop any part of the game at any time;
          your positions stay on Phoenix and in your wallet either way.
        </p>
      </Section>

      <Section title="11. Contact">
        <p>
          Questions about these terms: <Mail subject="Bazaar terms" />, or <Telegram /> on Telegram. See also the <Link className="underline" href="/privacy">privacy policy</Link>.
        </p>
      </Section>
    </LegalPage>
  );
}
