import type { Metadata } from "next";
import Link from "next/link";
import { REHABIFY_PHONE, REHABIFY_PHONE_TEL } from "@/lib/rehabifyContact";

export const metadata: Metadata = { title: "Urgent help" };

/**
 * Urgent help: plain text and a call button, no video and no scripts it depends on (invariant 3).
 * Rehabify's line, not 112 (owner, 17 Nov 2026: 112 doesn't work in Nigeria). The pathway's own
 * clinician-approved urgent screen (P7) adds the HMO's number and the nearest approved facility.
 * The warning signs listed mirror lib/redFlags.ts; [CLINICAL SIGN-OFF] the clinical lead confirms the wording.
 */
export default function CareUrgentPage() {
  return (
    <main className="min-h-screen bg-white px-4 py-8 text-rh-ink">
      <div className="mx-auto max-w-[460px] space-y-6">
        <h1 className="text-[30px] font-bold leading-tight text-red-800">If this is an emergency, get help now</h1>
        <p className="text-[18px] leading-relaxed">
          If you have severe pain, chest pain, trouble breathing, sudden weakness, numbness around your groin or bottom, or you can&apos;t control
          your bladder or bowels, don&apos;t wait.
        </p>
        <a href={`tel:${REHABIFY_PHONE_TEL}`} className="flex min-h-[60px] w-full items-center justify-center rounded-2xl bg-red-700 px-6 text-xl font-bold text-white">
          Call Rehabify on {REHABIFY_PHONE}
        </a>
        <p className="text-[18px] leading-relaxed">
          Or go to the nearest hospital emergency department straight away. In Lagos, you can also call <a href="tel:767" className="font-bold underline">767</a>.
        </p>
        <Link href="/care/talk" className="inline-block text-[16px] font-semibold underline">
          Not an emergency? Talk to a person
        </Link>
      </div>
    </main>
  );
}
