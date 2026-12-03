import type { Metadata } from "next";
import { Gate } from "@/ui/admin/Gate";

export const metadata: Metadata = { title: "Sign in", description: null, robots: { index: false, follow: false }, alternates: { canonical: null }, openGraph: null, twitter: null };

export default function Page() {
  return <Gate />;
}
