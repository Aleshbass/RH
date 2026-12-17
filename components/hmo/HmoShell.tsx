"use client";

/**
 * The HMO partner portal's frame: sidebar (Overview, Members and links, Pathways, Analytics, Team,
 * Settings), the organisation's name and logo, and the banners that matter (agreement not
 * accepted, two-step sign-in off, pilot status and cap). Data access is checked in Convex; this
 * only decides what to show.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import {
  BarChart3,
  Building2,
  FileSignature,
  LayoutDashboard,
  Link2,
  Loader2,
  Menu,
  Settings,
  ShieldAlert,
  Stethoscope,
  Users,
  X,
} from "@/components/icons";
import { cn } from "@/lib/utils";
import { hmoRefs, ROLE_LABEL, type PortalHome } from "./refs";
import type { Id } from "@/convex/_generated/dataModel";

const OrgContext = createContext<PortalHome | null>(null);

/** The current organisation's portal data (only inside HmoShell). */
export function useHmoOrg(): PortalHome {
  const org = useContext(OrgContext);
  if (!org) throw new Error("useHmoOrg outside HmoShell");
  return org;
}

const NAV = [
  { href: "", label: "Overview", icon: LayoutDashboard },
  { href: "/members", label: "Members and links", icon: Link2 },
  { href: "/pathways", label: "Pathways", icon: Stethoscope },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/team", label: "Team", icon: Users },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

const STATUS_LABEL: Record<PortalHome["status"], string> = {
  prospect: "Setting up",
  active_pilot: "Pilot live",
  active: "Live",
  suspended: "Paused",
};

export function HmoShell({ orgId, children }: { orgId: Id<"organisations">; children: ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const orgs = useQuery(hmoRefs.myPortalOrgs, isSignedIn ? {} : "skip");
  const member = orgs?.some((o) => o.orgId === orgId) ?? false;
  const org = useQuery(hmoRefs.portalHome, member ? { orgId } : "skip");

  useEffect(() => {
    if (isLoaded && !isSignedIn) router.replace("/hmo/login");
  }, [isLoaded, isSignedIn, router]);

  // Refresh the recorded two-step sign-in status from Clerk (needed to change member data)
  useEffect(() => {
    if (isSignedIn) fetch("/api/security/two-factor-sync", { method: "POST" }).catch(() => undefined);
  }, [isSignedIn]);

  useEffect(() => setMenuOpen(false), [pathname]);

  if (!isLoaded || !isSignedIn || orgs === undefined || (member && org === undefined)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-rh-canvas">
        <Loader2 className="h-6 w-6 animate-spin text-rh-ink/50" aria-label="Loading" />
      </div>
    );
  }
  if (!member || !org) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-rh-canvas px-4">
        <div className="max-w-md rounded-[1.5rem] bg-white p-8 text-center ring-1 ring-inset ring-rh-ink/[0.06]">
          <h1 className="text-xl font-bold">You don&apos;t have access to this organisation</h1>
          <p className="mt-2 text-[15px] text-rh-ink/70">Ask your organisation&apos;s admin to invite you, or open your own portal.</p>
          <Link href="/hmo" className="mt-5 inline-flex h-11 items-center rounded-full bg-rh-ink px-6 text-sm font-semibold text-white">
            Go to my portal
          </Link>
        </div>
      </div>
    );
  }

  const base = `/hmo/${orgId}`;
  const isActive = (href: string) => (href === "" ? pathname === base : pathname?.startsWith(base + href));
  const accent = org.branding.primaryColor ?? "#00cd0f";

  const nav = (
    <nav aria-label="Portal" className="space-y-1">
      {NAV.map((item) => (
        <Link
          key={item.href}
          href={base + item.href}
          aria-current={isActive(item.href) ? "page" : undefined}
          className={cn(
            "flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium transition-colors",
            isActive(item.href) ? "bg-white/10 text-white" : "text-white/70 hover:bg-white/5 hover:text-white"
          )}
        >
          <item.icon className="h-4 w-4" aria-hidden />
          {item.label}
        </Link>
      ))}
    </nav>
  );

  return (
    <OrgContext.Provider value={org}>
      <div className="min-h-screen bg-rh-canvas text-rh-ink lg:grid lg:grid-cols-[260px_1fr]">
        {/* Sidebar (desktop) */}
        <aside className="hidden min-h-screen flex-col bg-rh-ink p-5 lg:flex">
          <OrgBadge org={org} accent={accent} />
          <div className="mt-8 flex-1">{nav}</div>
          <p className="text-xs text-white/40">Rehabify Care · {org.orgNumber}</p>
        </aside>

        <div className="min-w-0">
          {/* Top bar (phones) */}
          <header className="flex items-center justify-between bg-rh-ink px-4 py-3 lg:hidden">
            <OrgBadge org={org} accent={accent} compact />
            <button type="button" onClick={() => setMenuOpen((o) => !o)} className="rounded-lg p-2 text-white" aria-expanded={menuOpen} aria-label="Menu">
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </header>
          {menuOpen && <div className="bg-rh-ink px-4 pb-4 lg:hidden">{nav}</div>}

          <main className="mx-auto w-full max-w-5xl space-y-4 px-4 py-6 sm:px-6 lg:py-10">
            {(orgs?.length ?? 0) > 1 && (
              <label className="flex items-center gap-2 text-sm">
                <span className="text-rh-ink/60">Organisation</span>
                <select
                  className="rounded-lg border-0 bg-white px-3 py-1.5 ring-1 ring-inset ring-rh-ink/15"
                  value={orgId}
                  onChange={(e) => router.push(`/hmo/${e.target.value}`)}
                >
                  {orgs!.map((o) => (
                    <option key={o.orgId} value={o.orgId}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <Banners org={org} base={base} />
            {children}
          </main>
        </div>
      </div>
    </OrgContext.Provider>
  );
}

function OrgBadge({ org, accent, compact = false }: { org: PortalHome; accent: string; compact?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      {org.branding.logoUrl ? (
        <Image src={org.branding.logoUrl} alt="" width={36} height={36} unoptimized className="h-9 w-9 rounded-lg bg-white object-contain p-0.5" />
      ) : (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: accent }}>
          <Building2 className="h-4 w-4 text-rh-ink" aria-hidden />
        </span>
      )}
      <div className="min-w-0">
        <p className="truncate text-[15px] font-semibold text-white">{org.name}</p>
        {!compact && (
          <p className="text-xs text-white/60">
            {ROLE_LABEL[org.myRole]} · {STATUS_LABEL[org.status]}
          </p>
        )}
      </div>
    </div>
  );
}

function Banners({ org, base }: { org: PortalHome; base: string }) {
  const items: ReactNode[] = [];
  if (org.careDisabled) {
    items.push(
      <Banner key="off" tone="red" icon={<ShieldAlert className="h-4 w-4" />}>
        Rehabify Care is paused for everyone at the moment. Members see a safe page with Rehabify&apos;s phone number.
      </Banner>
    );
  }
  if (!org.dpaAccepted) {
    items.push(
      <Banner key="dpa" tone="amber" icon={<FileSignature className="h-4 w-4" />}>
        {org.myRole === "hmo_admin" ? (
          <>
            Before anything else, read and accept the partner terms and data processing agreement.{" "}
            <Link href={`${base}/agreement`} className="font-semibold underline">
              Read and accept
            </Link>
          </>
        ) : (
          "Your organisation's admin needs to accept the data processing agreement before you can add members."
        )}
      </Banner>
    );
  }
  if (!org.myTwoFactor) {
    items.push(
      <Banner key="2fa" tone="amber" icon={<ShieldAlert className="h-4 w-4" />}>
        Turn on two-step sign-in to add members, links or team.{" "}
        <Link href={`${base}/settings#security`} className="font-semibold underline">
          Set it up
        </Link>
      </Banner>
    );
  }
  if (org.pilot.cap !== null) {
    items.push(
      <Banner key="pilot" tone="neutral">
        Pilot: {org.pilot.seatsAllocated.toLocaleString("en-NG")} of {org.pilot.cap.toLocaleString("en-NG")} member places given out
        {org.pilot.startDate ? ` · ${org.pilot.startDate} to ${org.pilot.endDate ?? "open"}` : ""}
        {org.orgOpen ? " · member links open" : " · member links open after go-live"}
      </Banner>
    );
  }
  return items.length ? <div className="space-y-2">{items}</div> : null;
}

function Banner({ tone, icon, children }: { tone: "amber" | "red" | "neutral"; icon?: ReactNode; children: ReactNode }) {
  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-2 rounded-xl px-4 py-3 text-sm",
        tone === "amber" && "bg-rh-peach text-[#7a4508]",
        tone === "red" && "bg-rh-blush text-[#9f1239]",
        tone === "neutral" && "bg-white text-rh-ink/75 ring-1 ring-inset ring-rh-ink/[0.06]"
      )}
    >
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <span>{children}</span>
    </div>
  );
}
