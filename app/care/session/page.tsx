"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "@/components/icons";
import { JoyAvatar } from "@/components/marketing/JoyAvatar";
import { CareFrame, careApi, careBtnSecondary, type CareOrgBranding } from "@/components/care/CareFrame";
import { REHABIFY_PHONE, REHABIFY_PHONE_TEL } from "@/lib/rehabifyContact";

type Session = {
  status: string;
  isDemo: boolean;
  verified: boolean;
  org: CareOrgBranding;
  caseRef: string | null;
} | null;

/**
 * /care/session: the member's check, found by their session cookie. The guided, video-led check
 * itself arrives with build prompt P7; until then this confirms the session is ready.
 */
export default function CareSessionPage() {
  const [session, setSession] = useState<Session | undefined>(undefined);
  useEffect(() => {
    careApi<Session>("session").then(setSession, () => setSession(null));
  }, []);

  if (session === undefined) {
    return (
      <CareFrame>
        <div className="flex justify-center py-20">
          <Loader2 className="h-7 w-7 animate-spin text-rh-ink/50" aria-label="Loading" />
        </div>
      </CareFrame>
    );
  }
  if (!session || !session.verified) {
    return (
      <CareFrame>
        <section className="space-y-4 pt-6 text-center">
          <h1 className="text-[26px] font-bold">This check has ended</h1>
          <p className="text-[17px] text-rh-ink/70">Open the link from your HMO again to carry on.</p>
        </section>
      </CareFrame>
    );
  }
  if (session.status === "escalated_human" || session.status === "escalated_urgent") {
    return (
      <CareFrame org={session.org} demo={session.isDemo}>
        <section className="space-y-4 pt-6 text-center">
          <JoyAvatar size={88} className="mx-auto" />
          <h1 className="text-[26px] font-bold">A physiotherapist will contact you</h1>
          <p className="text-[17px] text-rh-ink/70">{session.caseRef ? `Your reference is ${session.caseRef}.` : ""}</p>
          <a href={`tel:${REHABIFY_PHONE_TEL}`} className={careBtnSecondary}>
            Call Rehabify on {REHABIFY_PHONE}
          </a>
        </section>
      </CareFrame>
    );
  }
  return (
    <CareFrame org={session.org} demo={session.isDemo}>
      <section className="space-y-4 pt-6 text-center">
        <JoyAvatar size={112} className="mx-auto ring-4 ring-white" />
        <h1 className="text-[28px] font-bold tracking-tight">You&apos;re all set</h1>
        <p className="text-[17px] leading-relaxed text-rh-ink/70">
          Your check is ready to start. Joy will guide you through short questions, with captions and a text-only option if video doesn&apos;t load.
        </p>
      </section>
    </CareFrame>
  );
}
