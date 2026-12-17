"use client";

import type { ReactNode } from "react";
import { useParams } from "next/navigation";
import { HmoShell } from "@/components/hmo/HmoShell";
import type { Id } from "@/convex/_generated/dataModel";

export default function HmoOrgLayout({ children }: { children: ReactNode }) {
  const { orgId } = useParams<{ orgId: string }>();
  return <HmoShell orgId={orgId as Id<"organisations">}>{children}</HmoShell>;
}
