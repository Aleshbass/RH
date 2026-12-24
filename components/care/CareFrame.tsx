"use client";

/**
 * The frame every Rehabify Care member page sits in: the HMO's logo beside Rehabify's, the two
 * links that are always there ("I need urgent help", "Talk to a person"), and a demo ribbon when
 * it's a demo. Mobile first, narrow column on desktop, no heavy scripts.
 */
import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import { AlertTriangle, MessageCircle } from "@/components/icons";
import { t } from "@/lib/care/i18n/ui";

export type CareOrgBranding = {
  name: string;
  logoUrl: string | null;
  primaryColor: string | null;
  emergencyNumber: string | null;
  memberWhatsapp: string | null;
  memberPhone: string | null;
} | null;

export function CareFrame({
  org,
  demo = false,
  children,
  onTalk,
  onUrgent,
  locale,
}: {
  org?: CareOrgBranding;
  /** The member's language (Rehabify Care in Nigerian languages) */
  locale?: string | null;
  demo?: boolean;
  children: ReactNode;
  /** Opens "talk to a person"; without it the link goes to the contact page */
  onTalk?: () => void;
  /** Inside a check: shows the urgent screen and alerts a clinician; without it, the static urgent page */
  onUrgent?: () => void;
}) {
  return (
    <div className="min-h-screen bg-[#eeeeec] text-rh-ink">
      {demo && (
        <p role="note" className="bg-rh-ink px-4 py-2 text-center text-sm font-semibold text-rh-lime">
          {t(locale, "demoBanner")}
        </p>
      )}
      <header className="mx-auto flex w-full max-w-[460px] items-center justify-between gap-3 px-4 pt-4">
        <div className="flex min-w-0 items-center gap-2">
          {org?.logoUrl && <Image src={org.logoUrl} alt={org.name} width={36} height={36} unoptimized className="h-9 w-9 rounded-lg bg-white object-contain p-0.5" />}
          <span className="truncate text-sm font-semibold">{org ? `${org.name} × Rehabify` : "Rehabify Care"}</span>
        </div>
        {onUrgent ? (
          <button
            type="button"
            onClick={onUrgent}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-red-700 underline-offset-2 hover:underline"
          >
            <AlertTriangle className="h-4 w-4" aria-hidden />
            {t(locale, "urgentHelp")}
          </button>
        ) : (
          <Link href="/care/urgent" className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-red-700 underline-offset-2 hover:underline">
            <AlertTriangle className="h-4 w-4" aria-hidden />
            {t(locale, "urgentHelp")}
          </Link>
        )}
      </header>
      <main className="mx-auto w-full max-w-[460px] px-4 pb-28 pt-4">{children}</main>
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-rh-ink/10 bg-white/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        <div className="mx-auto flex max-w-[460px] items-center justify-between gap-3">
          <p className="text-xs leading-snug text-rh-ink/60">{t(locale, "footerLine")}</p>
          {onTalk ? (
            <button type="button" onClick={onTalk} className="inline-flex min-h-[48px] shrink-0 items-center gap-2 rounded-full bg-rh-ink px-4 text-sm font-semibold text-white">
              <MessageCircle className="h-4 w-4" aria-hidden /> {t(locale, "talkToPerson")}
            </button>
          ) : (
            <Link href="/care/talk" className="inline-flex min-h-[48px] shrink-0 items-center gap-2 rounded-full bg-rh-ink px-4 text-sm font-semibold text-white">
              <MessageCircle className="h-4 w-4" aria-hidden /> {t(locale, "talkToPerson")}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

/** The main action: a dark pill, as on the HMO page (24 Dec 2026). Presses down a little at once, so a tap always feels answered. */
export const careBtn =
  "inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full bg-rh-ink px-6 text-base font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-rh-ink-3 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink focus-visible:ring-offset-2 focus-visible:ring-offset-[#eeeeec] disabled:opacity-50";
export const careBtnSecondary =
  "inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full bg-white px-6 text-base font-semibold text-rh-ink ring-1 ring-inset ring-rh-ink/15 transition-transform duration-150 hover:bg-rh-ink/[0.04] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink disabled:opacity-50";
export const careField =
  "mt-1 block w-full rounded-xl border-0 bg-white px-4 py-3.5 text-[17px] text-rh-ink ring-1 ring-inset ring-rh-ink/15 placeholder:text-rh-ink/35 focus:outline-none focus:ring-2 focus:ring-rh-ink";

/** Calls the member API; throws the server's plain-language message on failure. */
export async function careApi<T>(action: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/care/${action}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error((data as { error?: string }).error ?? "Something went wrong. Please try again.");
  return data;
}
