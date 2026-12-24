"use client";

/**
 * The urgent screen inside a check (build prompt P7, invariant 3): static text and call buttons,
 * nothing that depends on video or on the network to show. Rehabify's line, not 112 (owner,
 * 17 Nov 2026: 112 doesn't work in Nigeria), the HMO's own emergency number when it has one, and
 * (an extra that loads if the connection allows) the HMO's approved facilities in the member's state.
 * No further questions.
 */
import { useEffect, useRef, useState } from "react";
import { MapPin, Phone } from "@/components/icons";
import { careField } from "@/components/care/CareFrame";
import { REHABIFY_PHONE, REHABIFY_PHONE_TEL } from "@/lib/rehabifyContact";
import { NIGERIAN_STATES } from "@/lib/care/hmoApplication";
import type { OrgBrandingView } from "@/lib/care/session/view";
import { t } from "@/lib/care/i18n/ui";

type Facility = { name: string; type: string; address: string | null; phone: string | null };

export function UrgentScreen({
  explanation,
  caseRef,
  org,
  demo,
  notified,
  locale = "en",
}: {
  explanation: string;
  caseRef: string | null;
  org: OrgBrandingView;
  demo: boolean;
  /** The clinician alert went through (false while it's on its way or if it failed) */
  notified: boolean;
  /** Static words only: the screen still shows at once, whatever the network is doing */
  locale?: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [state, setState] = useState("");
  const [facilities, setFacilities] = useState<Facility[] | null>(null);
  useEffect(() => heading.current?.focus(), []);
  useEffect(() => {
    if (!state || !org) return;
    let live = true;
    fetch(`/api/care/facilities?state=${encodeURIComponent(state)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: Facility[]) => live && setFacilities(rows))
      .catch(() => live && setFacilities([]));
    return () => {
      live = false;
    };
  }, [state, org]);

  return (
    <section className="space-y-6 rounded-3xl bg-white p-5 ring-2 ring-red-700" aria-labelledby="care-urgent-heading">
      <h1 id="care-urgent-heading" ref={heading} tabIndex={-1} className="text-[28px] font-bold leading-tight text-red-800 focus:outline-none">
        {t(locale, "getHelpNow")}
      </h1>
      <p className="text-[18px] leading-relaxed">{explanation}</p>
      <a href={`tel:${REHABIFY_PHONE_TEL}`} className="flex min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-red-700 px-6 text-xl font-bold text-white">
        <Phone className="h-5 w-5" aria-hidden /> {locale === "en" ? `Call Rehabify on ${REHABIFY_PHONE}` : t(locale, "callRehabify")}
      </a>
      {org?.emergencyNumber && (
        <a href={`tel:${org.emergencyNumber.replace(/[^\d+]/g, "")}`} className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-white px-6 text-lg font-semibold text-red-800 ring-2 ring-inset ring-red-700">
          <Phone className="h-5 w-5" aria-hidden /> {t(locale, "orgEmergency", { org: org.name, phone: org.emergencyNumber })}
        </a>
      )}
      <p className="text-[17px] leading-relaxed">
        {t(locale, "orHospital")}{" "}
        <a href="tel:767" className="font-bold underline">
          767
        </a>
        .
      </p>
      <p className="rounded-2xl bg-red-50 px-4 py-3 text-[16px] font-semibold text-red-900" role="status">
        {demo
          ? t(locale, "urgentDemo")
          : notified
            ? `${t(locale, "urgentTold")}${caseRef ? ` ${t(locale, "yourReference")} ${caseRef}.` : ""}`
            : t(locale, "urgentTelling")}
      </p>
      {org && (
        <div className="space-y-3 border-t border-rh-ink/10 pt-5">
          <label htmlFor="care-urgent-state" className="block text-[16px] font-semibold">
            {t(locale, "findHospital", { org: org.name })}
          </label>
          <select id="care-urgent-state" value={state} onChange={(e) => setState(e.target.value)} className={careField}>
            <option value="">{t(locale, "chooseState")}</option>
            {NIGERIAN_STATES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          {facilities && facilities.length === 0 && <p className="text-[15px] text-rh-ink/70">{t(locale, "noFacilities")}</p>}
          {facilities && facilities.length > 0 && (
            <ul className="space-y-2">
              {facilities.map((f) => (
                <li key={f.name} className="rounded-2xl bg-[#eeeeec] p-3">
                  <p className="flex items-center gap-2 font-semibold">
                    <MapPin className="h-4 w-4 shrink-0" aria-hidden /> {f.name}
                  </p>
                  {f.address && <p className="text-[15px] text-rh-ink/70">{f.address}</p>}
                  {f.phone && (
                    <a href={`tel:${f.phone}`} className="mt-1 inline-block text-[15px] font-semibold underline">
                      {t(locale, "callNumber", { phone: f.phone })}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
