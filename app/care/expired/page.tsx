import type { Metadata } from "next";
import { REHABIFY_PHONE, REHABIFY_PHONE_TEL } from "@/lib/rehabifyContact";

export const metadata: Metadata = { title: "Link expired" };

export default function CareExpiredPage() {
  return (
    <main className="min-h-screen bg-rh-canvas px-4 py-8 text-rh-ink">
      <div className="mx-auto max-w-[460px] space-y-5 text-center">
        <h1 className="text-[28px] font-bold leading-tight">This link has expired</h1>
        <p className="text-[17px] leading-relaxed text-rh-ink/75">Please ask your HMO for a new link. If you need care now, talk to Rehabify.</p>
        <a href={`tel:${REHABIFY_PHONE_TEL}`} className="flex min-h-[56px] w-full items-center justify-center rounded-full bg-rh-ink px-6 text-lg font-semibold text-white">
          Call Rehabify on {REHABIFY_PHONE}
        </a>
      </div>
    </main>
  );
}
