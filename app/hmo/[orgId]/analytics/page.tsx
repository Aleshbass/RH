"use client";

import { useHmoOrg } from "@/components/hmo/HmoShell";
import { Card, PageTitle, Stat } from "@/components/hmo/ui";

/**
 * Portal › Analytics. The full dashboard (outcome mix, time to clinician, adherence, pain and
 * function change, satisfaction, drop-off by step) arrives with build prompt P11, as totals only,
 * with groups smaller than ten hidden. Until then: the link funnel.
 */
export default function HmoAnalyticsPage() {
  const org = useHmoOrg();
  const t = org.linkTotals;
  return (
    <div className="space-y-4">
      <PageTitle title="Analytics" lead="Totals only. You never see an individual member's answers." />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Opened" value={t.opened.toLocaleString("en-NG")} />
        <Stat label="Verified" value={t.verified.toLocaleString("en-NG")} />
        <Stat label="Started" value={t.started.toLocaleString("en-NG")} />
        <Stat label="Completed" value={t.completed.toLocaleString("en-NG")} />
      </div>
      <Card title="Coming with your first members">
        <p className="text-[15px] leading-relaxed text-rh-ink/70">
          Once members start using Rehabify Care you&apos;ll see how many reached each level of care, how quickly a physiotherapist contacted
          them, how they kept up with their programmes, and how their pain and function changed. Groups of fewer than ten members are never
          shown, to protect privacy.
        </p>
      </Card>
    </div>
  );
}
