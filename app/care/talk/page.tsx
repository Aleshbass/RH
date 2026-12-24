import type { Metadata } from "next";
import { REHABIFY_PHONE, REHABIFY_PHONE_TEL } from "@/lib/rehabifyContact";

export const metadata: Metadata = { title: "Talk to a person" };

/**
 * "Talk to a person" before a check has started. Inside a check, the button opens a request that
 * always reaches a Rehabify clinician (P7).
 */
export default function CareTalkPage() {
  return (
    <main className="min-h-screen bg-[#eeeeec] px-4 py-8 text-rh-ink">
      <div className="mx-auto max-w-[460px] space-y-5">
        <h1 className="text-[28px] font-bold leading-tight">Talk to a person</h1>
        <p className="text-[17px] leading-relaxed text-rh-ink/75">
          You can speak to the Rehabify team at any time. If you&apos;ve already started your check, go back to it and tap &quot;Talk to a person&quot;:
          a licensed physiotherapist will contact you.
        </p>
        <a href={`tel:${REHABIFY_PHONE_TEL}`} className="flex min-h-[56px] w-full items-center justify-center rounded-full bg-rh-ink px-6 text-lg font-semibold text-white">
          Call Rehabify on {REHABIFY_PHONE}
        </a>
        <p className="text-[15px] text-rh-ink/60">If this is an emergency, call Rehabify or go to the nearest hospital now.</p>
      </div>
    </main>
  );
}
