import type { Metadata } from "next";
import { CareSessionShell } from "@/components/care/session/CareSessionShell";

export const metadata: Metadata = { title: "Your rehabilitation check" };

/**
 * /care/session: the member's guided check, found by their session cookie (build prompt P7).
 * Everything happens in the client shell; the server decides each step (/api/care/*).
 */
export default function CareSessionPage() {
  return <CareSessionShell />;
}
