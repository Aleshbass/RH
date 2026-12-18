"use client";

/**
 * The HMO partner portal's frame (Rehabify Care), on the same footing as the admin and physio
 * dashboards: a sidebar with the organisation's card and the pages (Overview, Members and links,
 * Pathways, Analytics, Usage, Team, Settings), a top bar with light/dark mode and the account, and
 * the banners that matter (agreement, two-step sign-in, pilot status and cap).
 *
 * Colours come from the portal tokens (bg-pt-surface, text-pt-ink, ...), which switch on their own
 * in dark mode. Data access is checked in Convex; this only decides what to show.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useAuth, useClerk, useUser } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import {
  BarChart3,
  Building2,
  FileSignature,
  FileText,
  LayoutDashboard,
  Link2,
  Loader2,
  LogOut,
  Menu,
  Settings,
  ShieldAlert,
  Stethoscope,
  Users,
  X,
} from "@/components/icons";
import { ClinicThemeProvider, ClinicThemeToggle } from "@/components/clinic/ClinicTheme";
import { NewTag } from "@/components/common/NewTag";
import { safeSignOut } from "@/lib/auth/safeSignOut";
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

/** When the full analytics and the usage statement went live (the "New" tag shows for 72 hours) */
const P11_SINCE = "2026-12-18T15:00:00Z";

const NAV: { href: string; label: string; icon: typeof LayoutDashboard; newSince?: string }[] = [
  { href: "", label: "Overview", icon: LayoutDashboard },
  { href: "/members", label: "Members and links", icon: Link2 },
  { href: "/pathways", label: "Pathways", icon: Stethoscope },
  { href: "/analytics", label: "Analytics", icon: BarChart3, newSince: P11_SINCE },
  { href: "/usage", label: "Usage", icon: FileText, newSince: P11_SINCE },
  { href: "/team", label: "Team", icon: Users },
  { href: "/settings", label: "Settings", icon: Settings },
];

const STATUS_LABEL: Record<PortalHome["status"], string> = {
  prospect: "Setting up",
  active_pilot: "Pilot live",
  active: "Live",
  suspended: "Paused",
};

export function HmoShell({ orgId, children }: { orgId: Id<"organisations">; children: ReactNode }) {
  return (
    <ClinicThemeProvider>
      <PortalFrame orgId={orgId}>{children}</PortalFrame>
    </ClinicThemeProvider>
  );
}

function PortalFrame({ orgId, children }: { orgId: Id<"organisations">; children: ReactNode }) {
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

  // Shared components follow the portal colours while it's open
  useEffect(() => {
    const root = document.documentElement;
    const before = root.dataset.portal;
    root.dataset.portal = "patient";
    return () => {
      if (before) root.dataset.portal = before;
      else delete root.dataset.portal;
    };
  }, []);

  if (!isLoaded || !isSignedIn || orgs === undefined || (member && org === undefined)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-pt-canvas">
        <Loader2 className="h-6 w-6 animate-spin text-pt-faint" aria-label="Loading" />
      </div>
    );
  }
  if (!member || !org) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-pt-canvas px-4 text-pt-ink">
        <div className="max-w-md rounded-3xl bg-pt-surface p-8 text-center ring-1 ring-inset ring-pt-line">
          <h1 className="text-xl font-bold">You don&apos;t have access to this organisation</h1>
          <p className="mt-2 text-[15px] text-pt-muted">Ask your organisation&apos;s admin to invite you, or open your own portal.</p>
          <Link href="/hmo" className="mt-5 inline-flex h-11 items-center rounded-full bg-pt-primary px-6 text-sm font-semibold text-pt-on-primary">
            Go to my portal
          </Link>
        </div>
      </div>
    );
  }

  const base = `/hmo/${orgId}`;
  const isActive = (href: string) => (href === "" ? pathname === base : pathname?.startsWith(base + href));
  const accent = org.branding.primaryColor ?? "#00cd0f";
  const current = NAV.find((n) => isActive(n.href)) ?? NAV[0];

  const nav = (
    <nav aria-label="Portal" className="space-y-1">
      {NAV.map((item) => {
        const active = isActive(item.href);
        return (
          <Link
            key={item.href}
            href={base + item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pt-accent/50",
              active ? "bg-pt-primary text-pt-on-primary" : "text-pt-muted hover:bg-pt-hover hover:text-pt-ink"
            )}
          >
            <item.icon className={cn("h-4 w-4 shrink-0", active ? "text-pt-accent" : "")} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.newSince && <NewTag since={item.newSince} />}
          </Link>
        );
      })}
    </nav>
  );

  const orgSwitcher = (orgs?.length ?? 0) > 1 && (
    <label className="block text-xs font-medium text-pt-faint">
      Organisation
      <select
        className="mt-1 block w-full rounded-xl border-0 bg-pt-sunken px-3 py-2 text-sm text-pt-ink ring-1 ring-inset ring-pt-line"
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
  );

  return (
    <OrgContext.Provider value={org}>
      <div className="min-h-screen bg-pt-canvas text-pt-ink lg:grid lg:grid-cols-[272px_1fr]">
        {/* Sidebar (desktop) */}
        <aside className="sticky top-0 hidden h-screen flex-col gap-6 border-r border-pt-line bg-pt-surface p-5 lg:flex">
          <PortalBrand />
          <OrgCard org={org} accent={accent} />
          {orgSwitcher}
          <div className="flex-1 overflow-y-auto">{nav}</div>
          <p className="text-xs text-pt-faint">Rehabify Care · {org.orgNumber}</p>
        </aside>

        <div className="min-w-0">
          <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-pt-line bg-pt-canvas/90 px-4 py-3 backdrop-blur sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-pt-surface text-pt-ink ring-1 ring-inset ring-pt-line lg:hidden"
                aria-expanded={menuOpen}
                aria-label="Menu"
              >
                {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-pt-faint lg:hidden">{org.name}</p>
                <p className="truncate text-sm font-semibold text-pt-ink">{current.label}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <ClinicThemeToggle className="h-10 w-10 rounded-xl bg-pt-surface text-pt-ink ring-1 ring-inset ring-pt-line hover:bg-pt-hover" />
              <AccountButton />
            </div>
          </header>
          {menuOpen && (
            <div className="space-y-4 border-b border-pt-line bg-pt-surface px-4 pb-5 pt-4 lg:hidden">
              <OrgCard org={org} accent={accent} />
              {orgSwitcher}
              {nav}
            </div>
          )}

          <main className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 sm:px-6 lg:py-8">
            <Banners org={org} base={base} />
            {children}
          </main>
        </div>
      </div>
    </OrgContext.Provider>
  );
}

function PortalBrand() {
  return (
    <div className="flex items-center gap-2.5">
      <Image src="/logos/rehabify-isotype-ii.png" alt="" width={32} height={32} className="h-8 w-8 rounded-lg" />
      <div className="leading-tight">
        <p className="text-[15px] font-bold text-pt-ink">Rehabify Care</p>
        <p className="text-xs text-pt-faint">for HMOs</p>
      </div>
    </div>
  );
}

function OrgCard({ org, accent }: { org: PortalHome; accent: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-2xl bg-pt-sunken p-3">
      {org.branding.logoUrl ? (
        <Image src={org.branding.logoUrl} alt="" width={40} height={40} unoptimized className="h-10 w-10 rounded-xl bg-white object-contain p-0.5" />
      ) : (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: accent }}>
          <Building2 className="h-4 w-4 text-rh-ink" aria-hidden />
        </span>
      )}
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-pt-ink">{org.name}</p>
        <p className="truncate text-xs text-pt-muted">
          {ROLE_LABEL[org.myRole]} · {STATUS_LABEL[org.status]}
        </p>
      </div>
    </div>
  );
}

function AccountButton() {
  const { user } = useUser();
  const { signOut } = useClerk();
  const [open, setOpen] = useState(false);
  const name = user?.fullName || user?.firstName || "Your account";
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl bg-pt-primary text-sm font-semibold text-pt-on-primary"
        aria-label="Account"
        aria-expanded={open}
      >
        {user?.imageUrl ? <Image src={user.imageUrl} alt="" width={40} height={40} unoptimized className="h-10 w-10 object-cover" /> : initials}
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-40 w-64 rounded-2xl bg-pt-surface p-2 shadow-lg ring-1 ring-pt-line">
          <div className="px-3 py-2">
            <p className="truncate text-sm font-semibold text-pt-ink">{name}</p>
            <p className="truncate text-xs text-pt-faint">{user?.primaryEmailAddress?.emailAddress}</p>
          </div>
          <button
            type="button"
            onClick={() => void safeSignOut(signOut, "/hmo/login")}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium text-pt-ink hover:bg-pt-hover"
          >
            <LogOut className="h-4 w-4" aria-hidden /> Sign out
          </button>
        </div>
      )}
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
        "flex items-start gap-2 rounded-2xl px-4 py-3 text-sm",
        tone === "amber" && "bg-pt-amber-bg text-pt-amber-fg",
        tone === "red" && "bg-pt-rose-bg text-pt-rose-fg",
        tone === "neutral" && "bg-pt-surface text-pt-muted ring-1 ring-inset ring-pt-line"
      )}
    >
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <span>{children}</span>
    </div>
  );
}
