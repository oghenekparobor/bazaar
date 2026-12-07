import type { Metadata } from "next";
import { LegalPage, List, Mail, Section, Telegram } from "@/ui/Legal";

export const metadata: Metadata = { title: "Privacy policy", description: "What Bazaar records, why, who else sees it, and how to have it deleted.", alternates: { canonical: "/privacy" } };

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      intro={
        <p>
          Bazaar records as little as it needs to run the game and to see which parts of it work. It never has your keys, recovery phrase or funds, it does not sell data, and it shows no ads.
        </p>
      }
    >
      <Section title="What Bazaar records">
        <p className="font-semibold">Live trades</p>
        <p>
          When you trade in Live mode, the game reports each trade to Bazaar, which checks it against the Solana network and keeps: your wallet address and the kind of wallet, the transaction signatures,
          the market, side, size, price, fees and times, and details of the trade such as leverage, crew, whether a stop-loss or take-profit was set, the trader you copied (if any) and how the trade ended.
          Once a day Bazaar reads Phoenix&apos;s public trade history for these wallets to confirm the amounts. All of this is already public on Solana.
        </p>
        <p className="font-semibold">Usage data</p>
        <p>
          To see which parts of the game work, Bazaar sends events such as &quot;game opened&quot; or &quot;trade opened&quot; to Mixpanel (stored in the EU) and page views to Vercel Web Analytics. These carry a
          random code for your device, a code made from your wallet address (never the address itself), your country, device type, operating system, browser, screen size and language, the site you came
          from, and whether you play on the web or in the dApp Store app. Amounts are sent only as ranges. Vercel uses your IP address to work out your country; the address itself is not sent to Mixpanel or kept
          in Bazaar&apos;s records. You can switch usage data off in the game under <em>Settings and privacy</em>.
        </p>
        <p className="font-semibold">Keeping the service safe</p>
        <p>
          To stop abuse, Bazaar counts requests per connection and per wallet. The count is stored under a scrambled code, not your address, and is deleted within minutes. Some requests are checked by
          Vercel BotID to tell people from bots. Vercel, which hosts Bazaar, keeps short-lived server logs.
        </p>
        <p className="font-semibold">On your device</p>
        <p>
          Your settings, Paper game, favourite traders and any reports waiting to be sent are kept in your browser&apos;s or the app&apos;s storage, on your device only. Clearing the site&apos;s data or the
          app&apos;s storage removes them.
        </p>
      </Section>

      <Section title="What Bazaar never collects">
        <List items={["Your recovery phrase, private keys or passwords.", "Your funds: every trade is signed by your own wallet.", "Your name or email address (see Privy below)."]} />
      </Section>

      <Section title="Who else sees data">
        <List
          items={[
            <>
              <strong>Privy</strong>, if you choose one-tap trading: Privy handles the email sign-in and secures the wallet it creates for you. Bazaar&apos;s records do not hold your email.
            </>,
            <>
              <strong>Phoenix and the Solana network</strong> receive your orders. Everything on Solana is public, and the open sea in Bazaar shows open positions that are public on Phoenix, yours included.
            </>,
            <>
              <strong>Helius</strong> answers the game&apos;s Solana requests, which include your wallet address and transactions.
            </>,
            <>
              <strong>Vercel</strong> hosts the site, the server and analytics; <strong>Mixpanel</strong> stores usage data; Bazaar&apos;s database host stores the trade records.
            </>,
            "Your wallet app, and Solana Mobile if you installed Bazaar from the dApp Store, under their own policies.",
          ]}
        />
        <p>Bazaar does not sell or rent data to anyone.</p>
      </Section>

      <Section title="How long it is kept">
        <p>
          Trade records are kept while Bazaar runs, unless you ask for them to be deleted. Usage data is kept by Mixpanel and Vercel under their retention settings. Abuse counts are deleted within minutes.
        </p>
      </Section>

      <Section title="Deleting your data">
        <p>
          Email <Mail subject="Delete my Bazaar data" /> with your wallet address. Bazaar may ask you to sign a short message with that wallet to show it is yours. Bazaar will then delete its trade records
          for that wallet, ask Mixpanel to delete the usage data tied to it, and, if you used one-tap trading, ask Privy to delete your account. Transactions already on Solana are public and permanent:
          nobody can delete those.
        </p>
      </Section>

      <Section title="Children">
        <p>Bazaar is for people aged 18 and over and does not knowingly collect data from anyone younger.</p>
      </Section>

      <Section title="Changes and contact">
        <p>
          This policy may change; the date at the top shows the latest version. Questions or requests: <Mail subject="Bazaar privacy" />, or <Telegram /> on Telegram.
        </p>
      </Section>
    </LegalPage>
  );
}
