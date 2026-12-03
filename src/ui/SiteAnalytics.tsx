"use client";

import { Analytics } from "@vercel/analytics/next";
import { sharing } from "@/analytics/product";

/** Page views. Off with the same switch as the rest of the usage data. */
export const SiteAnalytics = () => <Analytics beforeSend={(e) => (sharing() ? e : null)} />;
