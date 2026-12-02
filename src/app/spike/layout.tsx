import type { ReactNode } from "react";
import { requireDevPages } from "@/lib/devPages";

export default function DevOnlyLayout({ children }: { children: ReactNode }) {
  requireDevPages();
  return children;
}
