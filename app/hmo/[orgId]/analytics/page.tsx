"use client";

/**
 * Portal › Analytics (Rehabify Care, build prompt P11): totals only, from the daily rollups.
 * Funnel, completion, outcome mix, human-help requests, time to a physiotherapist, adherence,
 * pain change at day 14 and 28, satisfaction, and where members stop. Any figure about fewer than
 * 10 members is hidden. Members appear by RH ID only, and only those who agreed to share their
 * outcome with their HMO. CSV export of the totals.
 */
import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { makeFunctionReference } from "convex/server";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download, Loader2, ShieldCheck } from "@/components/icons";
import { useHmoOrg } from "@/components/hmo/HmoShell";
import { Card, PageTitle, Stat, btnSecondary, downloadText, field } from "@/components/hmo/ui";
import type { Id } from "@/convex/_generated/dataModel";

type Analytics = {
  funnel: { linksCreated: number; opened: number | null; verified: number | null; started: number | null; completed: number | null };
  completionRate: number | null;
  medianMinutes: number | null;
  outcomeMix: { AUTONOMOUS: number; CLINICIAN: number; URGENT_MEDICAL: number } | null;
  humanRequests: number | null;
  medianHoursToContact: number | null;
  adherencePct: number | null;
  painChange14: number | null;
  painChange28: number | null;
  satisfaction: number | null;
  checkIns: { done: number | null; missed: number | null };
  plans: { started: number | null; completed: number | null };
  dropOff: { node: string; pct: number }[] | null;
  series: { day: string; opened: number; completed: number; autonomous: number; clinician: number; urgent: number }[];
  sharedOutcomes: { rhId: string; outcome: string; day: string }[];
  links: { id: Id<"accessLinks">; label: string }[];
  isSynthetic: boolean;
  lastComputedAt: number | null;
  orgName: string;
};

const analyticsRef = makeFunctionReference<"query", { orgId: Id<"organisations">; from: string; to: string; linkId?: Id<"accessLinks"> }, Analytics>(
  "careAnalytics:orgAnalytics"
);

const SMALL = "Fewer than 10";
const OUTCOME_LABEL: Record<string, string> = { AUTONOMOUS: "Self-guided plan", CLINICIAN: "Physiotherapist", URGENT_MEDICAL: "Urgent" };
const NODE_LABEL: Record<string, string> = {
  before_start: "Before starting",
  intro: "Joy's introduction",
  red_flags: "Safety questions",
  pain_region: "Where the pain is",
  duration: "How long",
  severity: "How bad",
  function: "Daily life",
  leg_symptoms: "Leg symptoms",
  movement_bend: "Movement check",
};

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const RANGES = [
  { id: "7", label: "Last 7 days", days: 7 },
  { id: "30", label: "Last 30 days", days: 30 },
  { id: "90", label: "Last 90 days", days: 90 },
];

const fmt = (v: number | null, suffix = "") => (v === null ? SMALL : `${v.toLocaleString("en-NG")}${suffix}`);
const signed = (v: number | null) => (v === null ? SMALL : `${v > 0 ? "+" : ""}${v} points`);

export default function HmoAnalyticsPage() {
  const org = useHmoOrg();
  const [range, setRange] = useState("30");
  const [linkId, setLinkId] = useState<string>("");
  const { from, to } = useMemo(() => {
    const days = RANGES.find((r) => r.id === range)?.days ?? 30;
    const end = new Date();
    return { from: isoDay(new Date(end.getTime() - (days - 1) * 86_400_000)), to: isoDay(end) };
  }, [range]);
  const data = useQuery(analyticsRef, { orgId: org.orgId, from, to, ...(linkId ? { linkId: linkId as Id<"accessLinks"> } : {}) });

  const exportCsv = () => {
    if (!data) return;
    const rows: [string, string | number][] = [
      ["Organisation", data.orgName],
      ["From", from],
      ["To", to],
      ["Links created", data.funnel.linksCreated],
      ["Opened", fmt(data.funnel.opened)],
      ["Phone confirmed", fmt(data.funnel.verified)],
      ["Started the check", fmt(data.funnel.started)],
      ["Finished the check", fmt(data.funnel.completed)],
      ["Completion rate %", fmt(data.completionRate)],
      ["Median minutes to finish", fmt(data.medianMinutes)],
      ["Self-guided plan %", data.outcomeMix ? data.outcomeMix.AUTONOMOUS : SMALL],
      ["Physiotherapist %", data.outcomeMix ? data.outcomeMix.CLINICIAN : SMALL],
      ["Urgent %", data.outcomeMix ? data.outcomeMix.URGENT_MEDICAL : SMALL],
      ["Asked for a person", fmt(data.humanRequests)],
      ["Median hours to first contact", fmt(data.medianHoursToContact)],
      ["Plan adherence %", fmt(data.adherencePct)],
      ["Pain change by day 14 (0-10)", fmt(data.painChange14)],
      ["Pain change by day 28 (0-10)", fmt(data.painChange28)],
      ["Satisfaction (1-5)", fmt(data.satisfaction)],
    ];
    const csv = ["Metric,Value", ...rows.map(([k, v]) => `"${k}","${String(v).replace(/"/g, '""')}"`)].join("\n");
    downloadText(`rehabify-care-${org.orgNumber}-${from}-to-${to}.csv`, csv);
  };

  return (
    <div className="space-y-5">
      <PageTitle
        eyebrow="Rehabify Care"
        title="Analytics"
        lead="Totals only. You never see an individual member's answers, and any figure about fewer than 10 members is hidden."
        actions={
          <button type="button" className={btnSecondary} onClick={exportCsv} disabled={!data}>
            <Download className="h-4 w-4" aria-hidden /> Export CSV
          </button>
        }
      />

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm font-medium text-pt-muted">
          Dates
          <select className={field} value={range} onChange={(e) => setRange(e.target.value)}>
            {RANGES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-pt-muted">
          Link or cohort
          <select className={field} value={linkId} onChange={(e) => setLinkId(e.target.value)}>
            <option value="">All members</option>
            {(data?.links ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {data === undefined ? (
        <div className="flex h-64 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-pt-faint" aria-label="Loading" />
        </div>
      ) : (
        <>
          {data.isSynthetic && (
            <p className="rounded-2xl bg-pt-violet-bg px-4 py-3 text-sm text-pt-violet-fg">Demo organisation: the history here is made up, so you can see how the page works.</p>
          )}

          <section aria-label="Funnel" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat label="Links created" value={data.funnel.linksCreated.toLocaleString("en-NG")} tip="Personal and cohort links your team made in these dates." />
            <Stat label="Opened" value={fmt(data.funnel.opened)} tip="Members who opened their link and agreed to start." />
            <Stat label="Phone confirmed" value={fmt(data.funnel.verified)} tip="Members who proved the phone number on your roster is theirs (WhatsApp or text code)." />
            <Stat label="Started" value={fmt(data.funnel.started)} tip="Members who started Joy's guided check." />
            <Stat
              label="Finished"
              value={fmt(data.funnel.completed)}
              hint={data.completionRate !== null ? `${data.completionRate}% of those who opened` : undefined}
              tip="Members who reached a result: a self-guided plan, a physiotherapist, or urgent help."
            />
          </section>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <Card title="Members by day" lead="Who opened their link and who finished, each day.">
              {data.series.length ? (
                <div className="h-64 text-pt-muted">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.series} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.12} />
                      <XAxis dataKey="day" tickFormatter={(d: string) => d.slice(5)} tick={{ fontSize: 11, fill: "currentColor" }} axisLine={false} tickLine={false} minTickGap={16} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "currentColor" }} axisLine={false} tickLine={false} />
                      <Tooltip cursor={{ fillOpacity: 0.06 }} contentStyle={{ borderRadius: 12, border: "none", fontSize: 12 }} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="opened" name="Opened" fill="#8e9199" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="completed" name="Finished" fill="#00cd0f" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="rounded-2xl bg-pt-sunken p-6 text-center text-sm text-pt-muted">The trend shows once at least 10 members have opened their links in these dates.</p>
              )}
            </Card>

            <Card title="Where members were sent" lead="The rules decide; a physiotherapist is always one tap away.">
              {data.outcomeMix ? (
                <ul className="space-y-3">
                  {(Object.keys(OUTCOME_LABEL) as (keyof typeof OUTCOME_LABEL)[]).map((k) => {
                    const pct = data.outcomeMix![k as "AUTONOMOUS"];
                    return (
                      <li key={k}>
                        <div className="flex items-baseline justify-between text-sm">
                          <span className="font-medium text-pt-ink">{OUTCOME_LABEL[k]}</span>
                          <span className="tabular-nums text-pt-muted">{pct}%</span>
                        </div>
                        <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-pt-sunken">
                          <div className={k === "URGENT_MEDICAL" ? "h-full rounded-full bg-[#e11d48]" : k === "CLINICIAN" ? "h-full rounded-full bg-pt-ink" : "h-full rounded-full bg-rh-lime"} style={{ width: `${pct}%` }} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-pt-muted">{SMALL} members finished in these dates.</p>
              )}
            </Card>
          </div>

          <section aria-label="Care" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Median time to finish" value={data.medianMinutes === null ? SMALL : `${data.medianMinutes} min`} tip="Half of members finish Joy's check faster than this." />
            <Stat label="Asked for a person" value={fmt(data.humanRequests)} tip="Cases opened because the member tapped 'Talk to a person'." />
            <Stat label="Time to first contact" value={data.medianHoursToContact === null ? SMALL : `${data.medianHoursToContact} h`} tip="Median hours from a case opening to a physiotherapist contacting the member." />
            <Stat label="Plan adherence" value={fmt(data.adherencePct, "%")} tip="Of the days members were on a self-guided plan, the share on which they did at least one exercise." />
            <Stat label="Pain change by day 14" value={signed(data.painChange14)} tip="Average change in pain (0 to 10) from the first check to the day-14 check-in. Lower is better." />
            <Stat label="Pain change by day 28" value={signed(data.painChange28)} tip="Average change in pain from the first check to the day-28 check-in. Lower is better." />
            <Stat label="Satisfaction" value={data.satisfaction === null ? SMALL : `${data.satisfaction} / 5`} tip="Average answer to 'How happy are you with Rehabify Care?' at the last check-in." />
            <Stat label="Check-ins answered" value={fmt(data.checkIns.done)} hint={data.checkIns.missed !== null ? `${data.checkIns.missed} missed` : undefined} tip="Joy's WhatsApp check-ins on day 2, 7 and 14 of a plan." />
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Where members stop" lead="Of the members who didn't finish, where they left the check.">
              {data.dropOff?.length ? (
                <ul className="space-y-2">
                  {data.dropOff.map((d) => (
                    <li key={d.node} className="flex items-center gap-3 text-sm">
                      <span className="w-40 shrink-0 truncate text-pt-ink">{NODE_LABEL[d.node] ?? d.node}</span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-pt-sunken">
                        <span className="block h-full rounded-full bg-pt-ink" style={{ width: `${d.pct}%` }} />
                      </span>
                      <span className="w-10 text-right tabular-nums text-pt-muted">{d.pct}%</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-pt-muted">{SMALL} members stopped part-way in these dates.</p>
              )}
            </Card>

            <Card title="Members who shared their result with you" lead="RH IDs only, for members who agreed to share their outcome with their HMO.">
              {data.sharedOutcomes.length ? (
                <ul className="max-h-64 divide-y divide-pt-line overflow-y-auto">
                  {data.sharedOutcomes.map((s) => (
                    <li key={s.rhId + s.day} className="flex items-center justify-between py-2 text-sm">
                      <span className="font-mono text-pt-ink">{s.rhId}</span>
                      <span className="text-pt-muted">
                        {OUTCOME_LABEL[s.outcome] ?? s.outcome} · {s.day}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-pt-muted">No members have shared their result in these dates.</p>
              )}
            </Card>
          </div>

          <p className="flex items-start gap-2 text-xs leading-relaxed text-pt-faint">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            Figures are recalculated every hour from Rehabify&apos;s records{data.lastComputedAt ? ` (last at ${new Date(data.lastComputedAt).toLocaleString("en-NG", { hour: "numeric", minute: "2-digit", day: "numeric", month: "short" })})` : ""}. Members are counted on
            the day they started. Groups smaller than 10 are hidden to protect privacy. Pain and satisfaction come from members on self-guided plans who answered Joy&apos;s check-ins.
          </p>
        </>
      )}
    </div>
  );
}
