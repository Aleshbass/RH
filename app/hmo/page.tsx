import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "HMO partner portal",
  robots: { index: false, follow: false },
};

/**
 * The HMO partner portal's front door. The portal itself (accept invite, data agreement,
 * onboarding, members and links) arrives with build prompt P4; until then approved partners are
 * contacted by our team directly.
 */
export default function HmoPortalPlaceholder() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-rh-canvas px-4 text-rh-ink">
      <div className="w-full max-w-md rounded-[2rem] bg-white p-8 text-center ring-1 ring-inset ring-rh-ink/[0.06]">
        <p className="text-sm font-semibold text-rh-ink/60">Rehabify Care</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">HMO partner portal</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-rh-ink/70">
          Your portal opens once Rehabify approves your organisation. You&apos;ll receive an email invitation to set it up.
        </p>
        <Link href="/organisations/hmos#apply" className="mt-6 inline-flex h-11 items-center justify-center rounded-full bg-rh-lime px-6 text-sm font-semibold text-rh-ink hover:bg-rh-lime-deep">
          Apply to partner
        </Link>
      </div>
    </main>
  );
}
