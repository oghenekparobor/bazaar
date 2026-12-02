import { notFound } from "next/navigation";

/**
 * /debug and /spike are test pages. They 404 in production builds unless
 * NEXT_PUBLIC_ENABLE_DEV_PAGES=1 is set (e.g. to use /debug while recording the demo).
 */
export function requireDevPages() {
  if (process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_ENABLE_DEV_PAGES !== "1") notFound();
}
