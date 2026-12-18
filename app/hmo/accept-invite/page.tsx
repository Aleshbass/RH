"use client";

/**
 * /hmo/accept-invite?token=…: where an HMO invitation lands. Signed out, it explains which email
 * to use and offers sign-in or sign-up (coming back here after). Signed in with the invited
 * address, one button joins the organisation. The token is never logged or sent to analytics
 * (lib/sentryScrub.ts scrubs ?token=, lib/analytics/privacy.ts skips /hmo).
 */
import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth, useClerk } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import { Check, Loader2 } from "@/components/icons";
import { hmoRefs, ROLE_LABEL, errorText } from "@/components/hmo/refs";

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={<Shell><Loader2 className="mx-auto h-6 w-6 animate-spin text-pt-faint" /></Shell>}>
      <AcceptInvite />
    </Suspense>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-pt-sunken px-4 text-pt-ink">
      <div className="w-full max-w-md rounded-[2rem] bg-pt-surface p-8 ring-1 ring-inset ring-pt-line">
        <p className="text-sm font-semibold text-pt-faint">Rehabify Care</p>
        {children}
      </div>
    </main>
  );
}

function AcceptInvite() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const router = useRouter();
  const { isLoaded, isSignedIn } = useAuth();
  const { signOut } = useClerk();
  const status = useQuery(hmoRefs.inviteStatus, token ? { token } : "skip");
  const accept = useMutation(hmoRefs.acceptInvite);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const here = `/hmo/accept-invite?token=${encodeURIComponent(token)}`;

  if (!token) {
    return (
      <Shell>
        <h1 className="mt-1 text-2xl font-bold">This link is incomplete</h1>
        <p className="mt-3 text-[15px] text-pt-muted">Open the invitation email again and tap the button in it.</p>
      </Shell>
    );
  }
  if (status === undefined || !isLoaded) {
    return (
      <Shell>
        <Loader2 className="mx-auto mt-4 h-6 w-6 animate-spin text-pt-faint" aria-label="Loading" />
      </Shell>
    );
  }
  if (status.state !== "ok") {
    const text = {
      invalid: "This invitation link isn't valid. Check you opened the latest email.",
      expired: "This invitation has expired. Ask Rehabify or your organisation's admin to send a new one.",
      revoked: "This invitation was cancelled. Ask for a new one if you still need access.",
      accepted: "This invitation has already been used. Sign in to open your portal.",
    }[status.state];
    return (
      <Shell>
        <h1 className="mt-1 text-2xl font-bold">Invitation unavailable</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-pt-muted">{text}</p>
        <Link href="/hmo" className="mt-6 inline-flex h-11 items-center rounded-full bg-pt-primary px-6 text-sm font-semibold text-pt-on-primary">
          Go to the portal
        </Link>
      </Shell>
    );
  }

  return (
    <Shell>
      <h1 className="mt-1 text-2xl font-bold tracking-tight">Join {status.orgName}</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-pt-muted">
        You&apos;ve been invited to {status.orgName}&apos;s Rehabify Care portal as {ROLE_LABEL[status.role].toLowerCase()}. Use the email address
        the invitation was sent to: <strong className="font-semibold text-pt-ink">{status.emailHint}</strong>.
      </p>

      {!isSignedIn ? (
        <div className="mt-6 flex flex-col gap-2">
          <Link href={`/sign-up?redirect_url=${encodeURIComponent(here)}`} className="inline-flex h-11 items-center justify-center rounded-full bg-rh-lime px-6 text-sm font-semibold text-rh-ink">
            Create an account
          </Link>
          <Link href={`/sign-in?redirect_url=${encodeURIComponent(here)}`} className="inline-flex h-11 items-center justify-center rounded-full bg-pt-surface px-6 text-sm font-semibold ring-1 ring-inset ring-pt-line-strong">
            I already have an account
          </Link>
        </div>
      ) : !status.emailMatches ? (
        <div className="mt-6 space-y-3">
          <p className="rounded-xl bg-pt-amber-bg p-3 text-sm text-pt-amber-fg">
            You&apos;re signed in with a different email address. Sign out, then sign in with {status.emailHint}.
          </p>
          <button type="button" onClick={() => signOut({ redirectUrl: here })} className="inline-flex h-11 items-center rounded-full bg-pt-primary px-6 text-sm font-semibold text-pt-on-primary">
            Sign out and switch account
          </button>
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          <p className="flex items-start gap-2 text-sm text-pt-muted">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-pt-ink" />
            After joining, you&apos;ll be asked to turn on two-step sign-in. It protects your members&apos; data.
          </p>
          {error && <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-800" role="alert">{error}</p>}
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const res = await accept({ token });
                router.replace(`/hmo/${res.orgId}`);
              } catch (e) {
                setError(errorText(e));
                setBusy(false);
              }
            }}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-rh-lime px-6 text-sm font-semibold text-rh-ink disabled:opacity-60"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Join {status.orgName}
          </button>
        </div>
      )}
    </Shell>
  );
}
