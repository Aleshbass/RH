import type { Metadata } from "next";
import Link from "next/link";
import { pageMetadata } from "@/lib/seo/utils";
import { REVIEW_BUSINESS_DAYS } from "@/lib/care/hmoApplication";
import { Check } from "@/components/icons";

export const metadata: Metadata = pageMetadata({
  title: "Application received",
  description: "Thank you for applying to partner with Rehabify Care.",
  path: "/organisations/hmos/thanks",
  noIndex: true,
});

const REF = /^RH-APP-\d{6,}$/;

/** Where a submitted HMO application lands (its own URL so analytics can count completions). */
export default async function HmoThanksPage({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const { ref } = await searchParams;
  const appRef = ref && REF.test(ref) ? ref : null;
  return (
    <main className="min-h-screen bg-rh-canvas px-4 pb-20 pt-32 text-rh-ink sm:px-6 sm:pt-40">
      <div className="mx-auto max-w-2xl rounded-[2rem] bg-white p-6 ring-1 ring-inset ring-rh-ink/[0.06] sm:p-10">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-rh-lime">
          <Check className="h-6 w-6 text-rh-ink" />
        </span>
        <h1 className="mt-6 text-[32px] font-bold leading-tight tracking-tight sm:text-[40px]">Application received.</h1>
        {appRef && (
          <p className="mt-4 text-lg">
            Your reference is <strong className="font-bold">{appRef}</strong>.
          </p>
        )}
        <p className="mt-3 text-[17px] leading-relaxed text-rh-ink/70">
          We&apos;ll review your application within {REVIEW_BUSINESS_DAYS} business days. A copy is on its way to your inbox, and someone from
          our partnerships team will call or email you about a pilot.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link
            href="/organisations/hmos"
            className="inline-flex h-12 items-center justify-center rounded-full bg-rh-ink px-7 text-[15px] font-semibold text-white hover:bg-rh-ink/90"
          >
            Back to Rehabify Care for HMOs
          </Link>
        </div>
      </div>
    </main>
  );
}
