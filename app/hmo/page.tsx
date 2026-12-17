"use client";

/**
 * /hmo: the HMO partner portal's front door. Signed-in members of one organisation go straight
 * to it; members of several choose; everyone else is told how access works.
 */
import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { Loader2 } from "@/components/icons";
import { hmoRefs, ROLE_LABEL } from "@/components/hmo/refs";

export default function HmoPortalHome() {
  const { isLoaded, isSignedIn } = useAuth();
  const router = useRouter();
  const orgs = useQuery(hmoRefs.myPortalOrgs, isSignedIn ? {} : "skip");

  useEffect(() => {
    if (isLoaded && !isSignedIn) router.replace("/hmo/login");
    if (orgs && orgs.length === 1) router.replace(`/hmo/${orgs[0].orgId}`);
  }, [isLoaded, isSignedIn, orgs, router]);

  if (!isLoaded || !isSignedIn || orgs === undefined || orgs === null || orgs.length === 1) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-rh-canvas">
        <Loader2 className="h-6 w-6 animate-spin text-rh-ink/50" aria-label="Loading" />
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-rh-canvas px-4 text-rh-ink">
      <div className="w-full max-w-md rounded-[2rem] bg-white p-8 ring-1 ring-inset ring-rh-ink/[0.06]">
        <p className="text-sm font-semibold text-rh-ink/60">Rehabify Care</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">HMO partner portal</h1>
        {orgs.length === 0 ? (
          <>
            <p className="mt-3 text-[15px] leading-relaxed text-rh-ink/70">
              Your account isn&apos;t part of an HMO yet. Open the invitation email your organisation or Rehabify sent you, and sign in with
              the same email address.
            </p>
            <Link href="/organisations/hmos#apply" className="mt-6 inline-flex h-11 items-center rounded-full bg-rh-lime px-6 text-sm font-semibold text-rh-ink">
              Apply to partner
            </Link>
          </>
        ) : (
          <ul className="mt-5 space-y-2">
            {orgs.map((o) => (
              <li key={o.orgId}>
                <Link href={`/hmo/${o.orgId}`} className="flex items-center justify-between rounded-2xl bg-rh-canvas px-4 py-3 font-semibold hover:bg-rh-ink/[0.06]">
                  {o.name}
                  <span className="text-xs font-medium text-rh-ink/60">{ROLE_LABEL[o.role]}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
