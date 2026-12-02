import type { Metadata } from "next";
import { fetchQuery } from "convex/nextjs";
import { StatusView } from "@/components/status/StatusView";
import { getPublicStatusRef, type PublicStatus } from "@/components/status/statusTypes";

export const revalidate = 30;

export const metadata: Metadata = {
  title: "Rehabify status",
  description: "Live status and 90-day uptime for the Rehabify Partner API, webhooks, Partner Portal, website and Joy.",
  alternates: { types: { "application/rss+xml": "https://physioaroundme.com/api/v1/status/feed" } },
};

async function apiHealthy(): Promise<boolean | null> {
  try {
    const res = await fetch("https://api.physioaroundme.com/v1/health", { cache: "no-store", signal: AbortSignal.timeout(5_000) });
    return res.ok;
  } catch {
    return null;
  }
}

/** Public status page, also served at the root of status.physioaroundme.com (middleware.ts). */
export default async function StatusPage() {
  let data: PublicStatus | null = null;
  try {
    data = await fetchQuery(getPublicStatusRef, {});
  } catch {
    data = null;
  }
  return <StatusView data={data} apiHealthy={data ? null : await apiHealthy()} />;
}
