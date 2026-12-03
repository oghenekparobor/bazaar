import type { Metadata } from "next";
import { Geist, Geist_Mono, Pixelify_Sans, Silkscreen } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Market Day: Pixelify Sans for text, Silkscreen for small labels.
const pixelify = Pixelify_Sans({ variable: "--font-pixel", subsets: ["latin"] });
const silkscreen = Silkscreen({ variable: "--font-label", subsets: ["latin"], weight: "400" });

export const metadata: Metadata = {
  title: "Bazaar · Market Day",
  description: "Trade real Phoenix perps from a village of farms and one storefront.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${pixelify.variable} ${silkscreen.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
