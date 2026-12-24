import type { Metadata } from "next";
import type { ReactNode } from "react";
import { preconnect } from "react-dom";

// Member pages carry tokens and health answers: never indexed (headers in next.config.mjs too)
export const metadata: Metadata = {
  title: { default: "Your rehabilitation check", template: "%s | Rehabify Care" },
  robots: { index: false, follow: false },
};

export default function CareLayout({ children }: { children: ReactNode }) {
  // Joy's clips and pictures come from Cloudinary: open that connection while the page itself loads
  // (on a 3G line the DNS lookup and secure handshake alone cost about a second).
  preconnect("https://res.cloudinary.com");
  return children;
}
