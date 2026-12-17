import type { Metadata } from "next";
import type { ReactNode } from "react";

// Member pages carry tokens and health answers: never indexed (headers in next.config.mjs too)
export const metadata: Metadata = {
  title: { default: "Your rehabilitation check", template: "%s | Rehabify Care" },
  robots: { index: false, follow: false },
};

export default function CareLayout({ children }: { children: ReactNode }) {
  return children;
}
