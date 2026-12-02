"use client";

import { useEffect } from "react";
import Link from "next/link";
import NextImage from "next/image";
import { useRouter } from "next/navigation";
import {
  COMPONENT_NAMES,
  INCIDENT_STATUS_LABEL,
  formatWat,
  type ComponentStatus,
  type OverallStatus,
  type PublicStatus,
  type StatusIncident,
} from "./statusTypes";

const OVERALL: Record<OverallStatus, { label: string; tone: string }> = {
  operational: { label: "All systems operational", tone: "bg-[#00cd0f] text-rh-ink" },
  degraded: { label: "Some systems are slow", tone: "bg-amber-400 text-rh-ink" },
  partial_outage: { label: "Partial outage", tone: "bg-orange-500 text-white" },
  major_outage: { label: "Major outage", tone: "bg-red-600 text-white" },
  maintenance: { label: "Maintenance in progress", tone: "bg-rh-ink text-[#FAF6E7]" },
};

const COMPONENT: Record<ComponentStatus, { label: string; dot: string; text: string }> = {
  operational: { label: "Operational", dot: "bg-[#00cd0f]", text: "text-rh-ink/70" },
  degraded: { label: "Degraded", dot: "bg-amber-400", text: "text-amber-800" },
  outage: { label: "Outage", dot: "bg-red-600", text: "text-red-700" },
  maintenance: { label: "Maintenance", dot: "bg-rh-ink", text: "text-rh-ink" },
};

export function StatusShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-rh-canvas text-rh-ink antialiased">
      <header className="border-b border-rh-ink/10">
        <div className="max-w-3xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <Link href="/status" className="flex items-center gap-2.5 min-w-0">
            <NextImage src="/logos/MainRehabify.svg" alt="Rehabify Health" width={104} height={28} className="h-7 w-auto" />
            <span className="text-sm font-semibold text-rh-ink/70 border-l border-rh-ink/15 pl-2.5">Status</span>
          </Link>
          <nav className="flex items-center gap-4 text-xs font-medium text-rh-ink/70">
            <a href="https://docs.physioaroundme.com" className="hover:text-rh-ink">
              Docs
            </a>
            <a href="/api/v1/status/feed" className="hover:text-rh-ink">
              RSS
            </a>
          </nav>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 py-8 space-y-8">{children}</main>
      <footer className="max-w-3xl mx-auto px-4 pb-10 text-xs text-rh-ink/60 space-y-1">
        <p>
          Checked every 5 minutes from outside our servers. Machine-readable: <code className="font-mono">GET https://api.physioaroundme.com/v1/status</code>.
        </p>
        <p>
          Something wrong that isn&apos;t shown here? Email <a className="underline" href="mailto:partners@physioaroundme.com">partners@physioaroundme.com</a>.
        </p>
      </footer>
    </div>
  );
}

function dayRange(firstDay: string, count: number): string[] {
  const start = Date.parse(`${firstDay}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10));
}

function UptimeBars({ firstDay, days }: { firstDay: string; days: PublicStatus["components"][number]["days"] }) {
  const byDay = new Map(days.map((d) => [d.day, d]));
  return (
    <div className="flex gap-px h-8 items-stretch" role="img" aria-label="Daily status for the last 90 days">
      {dayRange(firstDay, 90).map((day) => {
        const d = byDay.get(day);
        const tone = !d ? "bg-rh-ink/10" : d.outages > 0 ? "bg-red-600" : d.degraded > 0 ? "bg-amber-400" : "bg-[#00cd0f]";
        const label = !d
          ? `${day}: no data`
          : d.outages > 0
            ? `${day}: outage for about ${d.outages * 5} min`
            : d.degraded > 0
              ? `${day}: degraded for about ${d.degraded * 5} min`
              : `${day}: no problems`;
        return <span key={day} title={label} className={`flex-1 min-w-0 rounded-[2px] ${tone}`} />;
      })}
    </div>
  );
}

export function IncidentCard({ incident, link = true }: { incident: StatusIncident; link?: boolean }) {
  const affected = incident.components.map((c) => COMPONENT_NAMES[c] ?? c).join(", ");
  const window =
    incident.impact === "maintenance" && incident.scheduledFor
      ? `${formatWat(incident.scheduledFor)} – ${incident.scheduledUntil ? formatWat(incident.scheduledUntil) : "until done"}`
      : null;
  return (
    <article className="rounded-2xl border border-rh-ink/10 bg-white p-5 space-y-3">
      <div className="space-y-1">
        <h3 className="text-base font-semibold text-rh-ink">
          {link ? (
            <Link href={`/status/incidents/${incident.id}`} className="hover:underline underline-offset-4">
              {incident.title}
            </Link>
          ) : (
            incident.title
          )}
        </h3>
        <p className="text-xs text-rh-ink/60">
          {INCIDENT_STATUS_LABEL[incident.status] ?? incident.status} · Affects {affected}
          {window ? ` · ${window}` : ""}
        </p>
      </div>
      <ol className="space-y-3">
        {incident.updates.map((u, i) => (
          <li key={i} className="text-sm leading-relaxed">
            <p className="text-xs font-semibold text-rh-ink">
              {INCIDENT_STATUS_LABEL[u.status] ?? u.status} <span className="font-normal text-rh-ink/60">· {formatWat(u.at)}</span>
            </p>
            <p className="text-rh-ink/80 whitespace-pre-line">{u.body}</p>
          </li>
        ))}
      </ol>
    </article>
  );
}

/** Live view: re-fetches every 60 s. `data` is null when the status service itself can't be reached. */
export function StatusView({ data, apiHealthy }: { data: PublicStatus | null; apiHealthy: boolean | null }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 60_000);
    return () => clearInterval(timer);
  }, [router]);

  if (!data) {
    return (
      <StatusShell>
        <div className="rounded-2xl bg-red-600 text-white p-5">
          <p className="font-semibold">We can&apos;t load live status right now</p>
          <p className="text-sm mt-1 opacity-90">
            {apiHealthy === false
              ? "The Partner API health check is failing too. We're likely having a major outage and are working on it."
              : "The status service didn't answer. The Partner API itself may still be working."}
          </p>
        </div>
      </StatusShell>
    );
  }

  const overall = OVERALL[data.overall];
  return (
    <StatusShell>
      <section className={`rounded-2xl p-5 ${overall.tone}`}>
        <p className="text-lg font-semibold">{overall.label}</p>
        {data.lastCheckedAt && <p className="text-xs mt-1 opacity-80">Last checked {formatWat(data.lastCheckedAt)}</p>}
      </section>

      {data.activeIncidents.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-rh-ink/60">Now</h2>
          {data.activeIncidents.map((i) => (
            <IncidentCard key={i.id} incident={i} />
          ))}
        </section>
      )}

      {data.scheduled.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-rh-ink/60">Scheduled maintenance</h2>
          {data.scheduled.map((i) => (
            <IncidentCard key={i.id} incident={i} />
          ))}
        </section>
      )}

      <section className="rounded-2xl border border-rh-ink/10 bg-white divide-y divide-rh-ink/10">
        {data.components.map((c) => {
          const s = COMPONENT[c.status];
          return (
            <div key={c.id} className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-rh-ink">{c.name}</p>
                  <p className="text-xs text-rh-ink/60">{c.description}</p>
                </div>
                <span className={`flex items-center gap-1.5 text-xs font-medium shrink-0 ${s.text}`}>
                  <span className={`w-2 h-2 rounded-full ${s.dot}`} aria-hidden="true" />
                  {s.label}
                </span>
              </div>
              <UptimeBars firstDay={data.firstDay} days={c.days} />
              <div className="flex justify-between text-[11px] text-rh-ink/55">
                <span>90 days ago</span>
                <span>{c.uptime !== null ? `${c.uptime.toFixed(2)}% uptime` : "Collecting data"}</span>
                <span>Today</span>
              </div>
            </div>
          );
        })}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-rh-ink/60">Past 14 days</h2>
        {data.recentIncidents.length === 0 ? (
          <p className="text-sm text-rh-ink/70">No incidents reported.</p>
        ) : (
          data.recentIncidents.map((i) => <IncidentCard key={i.id} incident={i} />)
        )}
      </section>
    </StatusShell>
  );
}
