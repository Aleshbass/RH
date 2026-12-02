import { makeFunctionReference } from "convex/server";

export type ComponentStatus = "operational" | "degraded" | "outage" | "maintenance";
export type OverallStatus = "operational" | "degraded" | "partial_outage" | "major_outage" | "maintenance";

export interface StatusIncident {
  id: string;
  title: string;
  impact: "maintenance" | "minor" | "major" | "critical";
  status: "scheduled" | "investigating" | "identified" | "monitoring" | "resolved";
  components: string[];
  startedAt: number;
  scheduledFor: number | null;
  scheduledUntil: number | null;
  resolvedAt: number | null;
  updates: Array<{ at: number; status: string; body: string }>;
}

export interface PublicStatus {
  overall: OverallStatus;
  firstDay: string;
  generatedAt: number;
  lastCheckedAt: number | null;
  components: Array<{
    id: string;
    name: string;
    description: string;
    status: ComponentStatus;
    latencyMs: number | null;
    checkedAt: number | null;
    uptime: number | null;
    days: Array<{ day: string; checks: number; degraded: number; outages: number; avgLatencyMs: number | null }>;
  }>;
  activeIncidents: StatusIncident[];
  scheduled: StatusIncident[];
  recentIncidents: StatusIncident[];
}

// New code uses function references by name (the generated `api` type is at TypeScript's depth limit).
export const getPublicStatusRef = makeFunctionReference<"query", Record<string, never>, PublicStatus>("statusPage:getPublicStatus");
export const getPublicIncidentRef = makeFunctionReference<"query", { incidentId: string }, StatusIncident | null>("statusPage:getPublicIncident");
export const listIncidentsForFeedRef = makeFunctionReference<"query", Record<string, never>, StatusIncident[]>("statusPage:listIncidentsForFeed");

export const COMPONENT_NAMES: Record<string, string> = {
  api: "Partner API",
  webhooks: "Webhook delivery",
  portal: "Partner Portal",
  website: "Website and patient app",
  joy: "Joy on WhatsApp",
  docs: "Developer docs",
};

export const INCIDENT_STATUS_LABEL: Record<string, string> = {
  scheduled: "Scheduled",
  investigating: "Investigating",
  identified: "Identified",
  monitoring: "Monitoring",
  resolved: "Resolved",
};

export function formatWat(ms: number): string {
  return new Date(ms).toLocaleString("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " WAT";
}
