"use client";

/**
 * Portal › Usage (Rehabify Care, build prompt P11): a read-only statement of what Rehabify counts
 * for billing each month (members activated, checks finished, physiotherapist cases opened) and
 * the pilot's member places. Invoices come from Rehabify; nothing here can be changed.
 */
import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { makeFunctionReference } from "convex/server";
import { Loader2 } from "@/components/icons";
import { useHmoOrg } from "@/components/hmo/HmoShell";
import { Card, PageTitle, Stat, field } from "@/components/hmo/ui";
import type { Id } from "@/convex/_generated/dataModel";

type Usage = {
  month: string;
  pricingModel: string | null;
  counts: { member_activated: number; assessment_completed: number; clinician_case_opened: number };
  pilotCap: number | null;
  seatsUsed: number;
  activatedAllTime: number;
};
const usageRef = makeFunctionReference<"query", { orgId: Id<"organisations">; month: string }, Usage>("careAnalytics:orgUsage");

const MODEL: Record<string, string> = {
  per_member_per_month: "Per member, per month",
  per_assessment: "Per check finished",
  per_case: "Per physiotherapist case",
};

function lastMonths(n: number) {
  const out: { id: string; label: string }[] = [];
  const d = new Date();
  for (let i = 0; i < n; i++) {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    out.push({ id: m.toISOString().slice(0, 7), label: m.toLocaleDateString("en-NG", { month: "long", year: "numeric", timeZone: "UTC" }) });
  }
  return out;
}

export default function HmoUsagePage() {
  const org = useHmoOrg();
  const months = useMemo(() => lastMonths(6), []);
  const [month, setMonth] = useState(months[0].id);
  const usage = useQuery(usageRef, { orgId: org.orgId, month });

  return (
    <div className="space-y-5">
      <PageTitle
        eyebrow="Rehabify Care"
        title="Usage"
        lead="What Rehabify counts for your invoice each month. Read-only: invoices come from Rehabify, and this page never shows who the members are."
      />
      <label className="block max-w-xs text-sm font-medium text-pt-muted">
        Month
        <select className={field} value={month} onChange={(e) => setMonth(e.target.value)}>
          {months.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      {usage === undefined ? (
        <div className="flex h-40 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-pt-faint" aria-label="Loading" />
        </div>
      ) : (
        <>
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat label="Members activated" value={usage.counts.member_activated.toLocaleString("en-NG")} tip="Members who confirmed their phone number for the first time." />
            <Stat label="Checks finished" value={usage.counts.assessment_completed.toLocaleString("en-NG")} tip="Joy's guided checks that reached a result." />
            <Stat label="Physiotherapist cases" value={usage.counts.clinician_case_opened.toLocaleString("en-NG")} tip="Cases opened for a Rehabify physiotherapist: from the check, a member's request or a check-in." />
          </section>
          <Card title="Your agreement">
            <dl className="grid gap-4 sm:grid-cols-3">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-pt-faint">Pricing</dt>
                <dd className="mt-1 text-[15px] font-medium text-pt-ink">{usage.pricingModel ? MODEL[usage.pricingModel] ?? usage.pricingModel : "As agreed with Rehabify"}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-pt-faint">Pilot member places</dt>
                <dd className="mt-1 text-[15px] font-medium text-pt-ink">
                  {usage.pilotCap !== null ? `${usage.seatsUsed.toLocaleString("en-NG")} of ${usage.pilotCap.toLocaleString("en-NG")} given out` : "No cap"}
                </dd>
                {usage.pilotCap !== null && (
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-pt-sunken">
                    <div className="h-full rounded-full bg-rh-lime" style={{ width: `${Math.min(100, Math.round((usage.seatsUsed / Math.max(1, usage.pilotCap)) * 100))}%` }} />
                  </div>
                )}
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-pt-faint">Members activated so far</dt>
                <dd className="mt-1 text-[15px] font-medium text-pt-ink">{usage.activatedAllTime.toLocaleString("en-NG")}</dd>
              </div>
            </dl>
          </Card>
          <p className="text-xs text-pt-faint">Questions about an invoice? Email partners@physioaroundme.com with your organisation number ({org.orgNumber}).</p>
        </>
      )}
    </div>
  );
}
