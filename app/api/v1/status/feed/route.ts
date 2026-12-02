import { fetchQuery } from "convex/nextjs";
import { COMPONENT_NAMES, INCIDENT_STATUS_LABEL, formatWat, listIncidentsForFeedRef, type StatusIncident } from "@/components/status/statusTypes";
import { PUBLIC_CORS } from "@/lib/partner-api/public";
import { escapeXml, rssDocument } from "@/lib/rss";

export const revalidate = 60;

/** RSS 2.0 feed of incidents and maintenance (status.physioaroundme.com/feed.xml). */
export async function GET() {
  let incidents: StatusIncident[] = [];
  try {
    incidents = await fetchQuery(listIncidentsForFeedRef, {});
  } catch {
    return new Response("Status feed unavailable", { status: 503, headers: { ...PUBLIC_CORS, "Cache-Control": "no-store" } });
  }
  const xml = rssDocument({
    title: "Rehabify status",
    link: "https://status.physioaroundme.com",
    selfUrl: "https://status.physioaroundme.com/feed.xml",
    description: "Incidents and scheduled maintenance for the Rehabify Partner API, webhooks, Partner Portal, website and Joy.",
    items: incidents.map((i) => {
      const latest = i.updates[0];
      const affected = i.components.map((c) => COMPONENT_NAMES[c] ?? c).join(", ");
      const updates = i.updates
        .map((u) => `<p><strong>${escapeXml(INCIDENT_STATUS_LABEL[u.status] ?? u.status)}</strong> · ${escapeXml(formatWat(u.at))}<br/>${escapeXml(u.body)}</p>`)
        .join("");
      return {
        title: `${INCIDENT_STATUS_LABEL[i.status] ?? i.status}: ${i.title}`,
        link: `https://status.physioaroundme.com/incidents/${i.id}`,
        // A new guid per update, so readers show each update
        guid: `${i.id}-${latest?.at ?? i.startedAt}`,
        pubDate: new Date(latest?.at ?? i.startedAt),
        descriptionHtml: `<p>Affects: ${escapeXml(affected)}</p>${updates}`,
      };
    }),
  });
  return new Response(xml, {
    headers: { ...PUBLIC_CORS, "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=60" },
  });
}
