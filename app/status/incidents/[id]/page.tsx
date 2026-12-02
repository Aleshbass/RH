import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { fetchQuery } from "convex/nextjs";
import { IncidentCard, StatusShell } from "@/components/status/StatusView";
import { getPublicIncidentRef } from "@/components/status/statusTypes";

export const revalidate = 30;

type Props = { params: Promise<{ id: string }> };

async function load(id: string) {
  if (!/^[a-z0-9]{10,64}$/i.test(id)) return null;
  try {
    return await fetchQuery(getPublicIncidentRef, { incidentId: id });
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const incident = await load((await params).id);
  return { title: incident ? `${incident.title} · Rehabify status` : "Incident · Rehabify status", robots: { index: false } };
}

export default async function IncidentPage({ params }: Props) {
  const incident = await load((await params).id);
  if (!incident) notFound();
  return (
    <StatusShell>
      <Link href="/status" className="text-xs font-medium text-rh-ink/70 hover:text-rh-ink">
        ← Current status
      </Link>
      <IncidentCard incident={incident} link={false} />
    </StatusShell>
  );
}
