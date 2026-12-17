import type { Metadata } from "next";
import type { ReactNode } from "react";

// The HMO partner portal is private: never indexed, never in previews
export const metadata: Metadata = {
  title: { default: "HMO partner portal", template: "%s | Rehabify Care" },
  robots: { index: false, follow: false },
};

export default function HmoLayout({ children }: { children: ReactNode }) {
  return children;
}
