import { fetchQuery } from "convex/nextjs";
import { getPublicStatusRef } from "@/components/status/statusTypes";
import { PUBLIC_CORS } from "@/lib/partner-api/public";

export const revalidate = 30;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: PUBLIC_CORS });
}

/** GET /v1/status — the status page as JSON, for partners' own monitoring. No key needed. */
export async function GET() {
  try {
    const s = await fetchQuery(getPublicStatusRef, {});
    const incident = (i: (typeof s.activeIncidents)[number]) => ({
      id: i.id,
      title: i.title,
      impact: i.impact,
      status: i.status,
      components: i.components,
      started_at: new Date(i.startedAt).toISOString(),
      scheduled_for: i.scheduledFor ? new Date(i.scheduledFor).toISOString() : null,
      scheduled_until: i.scheduledUntil ? new Date(i.scheduledUntil).toISOString() : null,
      resolved_at: i.resolvedAt ? new Date(i.resolvedAt).toISOString() : null,
      url: `https://status.physioaroundme.com/incidents/${i.id}`,
      updates: i.updates.map((u) => ({ at: new Date(u.at).toISOString(), status: u.status, body: u.body })),
    });
    return Response.json(
      {
        object: "status",
        status: s.overall,
        page_url: "https://status.physioaroundme.com",
        last_checked_at: s.lastCheckedAt ? new Date(s.lastCheckedAt).toISOString() : null,
        components: s.components.map((c) => ({
          id: c.id,
          name: c.name,
          status: c.status,
          latency_ms: c.latencyMs,
          uptime_90d: c.uptime,
        })),
        active_incidents: s.activeIncidents.map(incident),
        scheduled_maintenance: s.scheduled.map(incident),
      },
      { headers: { ...PUBLIC_CORS, "Cache-Control": "public, max-age=30" } }
    );
  } catch {
    return Response.json(
      { object: "status", status: "unknown", page_url: "https://status.physioaroundme.com", error: "Status data is unavailable right now." },
      { status: 503, headers: { ...PUBLIC_CORS, "Cache-Control": "no-store" } }
    );
  }
}
