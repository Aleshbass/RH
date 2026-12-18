"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { ArrowRight, Check, Circle, ExternalLink } from "@/components/icons";
import { useHmoOrg } from "@/components/hmo/HmoShell";
import { hmoRefs, errorText } from "@/components/hmo/refs";
import { Card, PageTitle, Stat, btnPrimary, btnSecondary } from "@/components/hmo/ui";

const STEP_LINK: Record<string, string> = {
  profile: "/settings#profile",
  team: "/team",
  providers: "/settings#providers",
  roster: "/members#roster",
  pathways: "/pathways",
  demo: "",
  go_live: "",
};

/** Portal › Overview: the onboarding checklist, key numbers and the go-live request. */
export default function HmoOverviewPage() {
  const org = useHmoOrg();
  const base = `/hmo/${org.orgId}`;
  const markDemo = useMutation(hmoRefs.markDemoViewed);
  const requestGoLive = useMutation(hmoRefs.requestGoLive);
  const [busy, setBusy] = useState(false);
  const isAdmin = org.myRole === "hmo_admin";
  const done = org.onboarding.filter((s) => s.done).length;

  return (
    <div className="space-y-4">
      <PageTitle title={`Welcome to ${org.name}`} lead={`Organisation ${org.orgNumber}. Set up your Rehabify Care pilot here, then share links with your members.`} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Members on roster" value={org.rosterCount.toLocaleString("en-NG")} />
        <Stat label="Links opened" value={org.linkTotals.opened.toLocaleString("en-NG")} />
        <Stat label="Checks started" value={org.linkTotals.started.toLocaleString("en-NG")} />
        <Stat label="Checks completed" value={org.linkTotals.completed.toLocaleString("en-NG")} />
      </div>

      <Card title="Set up your pilot" lead={`${done} of ${org.onboarding.length} steps done.`}>
        <ol className="space-y-2">
          {!org.dpaAccepted && (
            <li className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-pt-amber-bg p-4">
              <span className="flex items-center gap-3 font-semibold text-pt-amber-fg">
                <Circle className="h-5 w-5" aria-hidden />
                Accept the partner terms and data processing agreement
              </span>
              {isAdmin && (
                <Link href={`${base}/agreement`} className={btnSecondary}>
                  Read and accept
                </Link>
              )}
            </li>
          )}
          {org.onboarding.map((s, i) => (
            <li key={s.step} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-pt-sunken p-4">
              <span className="flex items-center gap-3">
                {s.done ? (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-rh-lime">
                    <Check className="h-3.5 w-3.5 text-pt-ink" aria-hidden />
                  </span>
                ) : (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-pt-surface text-xs font-bold text-pt-faint ring-1 ring-inset ring-pt-line-strong">
                    {i + 1}
                  </span>
                )}
                <span className={s.done ? "text-pt-faint line-through decoration-pt-faint" : "font-medium"}>{s.label}</span>
                <span className="sr-only">{s.done ? "(done)" : "(to do)"}</span>
              </span>

              {s.step === "demo" ? (
                <a
                  href="/care/demo"
                  target="_blank"
                  rel="noopener"
                  onClick={() => markDemo({ orgId: org.orgId }).catch(() => undefined)}
                  className={btnSecondary}
                >
                  Open the demo <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : s.step === "go_live" ? (
                org.goLiveApprovedAt ? (
                  <span className="text-sm font-semibold">Live</span>
                ) : org.goLiveRequestedAt ? (
                  <span className="text-sm text-pt-faint">Requested. Rehabify will confirm.</span>
                ) : isAdmin ? (
                  <button
                    type="button"
                    disabled={busy}
                    className={btnPrimary}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await requestGoLive({ orgId: org.orgId });
                        toast.success("Sent. Rehabify will check everything and switch your member links on.");
                      } catch (e) {
                        toast.error(errorText(e));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Ask to go live
                  </button>
                ) : null
              ) : (
                <Link href={base + STEP_LINK[s.step]} className="inline-flex items-center gap-1 text-sm font-semibold underline-offset-2 hover:underline">
                  {s.done ? "Review" : "Start"} <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </li>
          ))}
        </ol>
      </Card>

      <Card title="Until you go live">
        <p className="text-[15px] leading-relaxed text-pt-muted">
          You can import members and create links now. Members who open a link before go-live see an &quot;opening soon&quot; page, and nothing
          starts until Rehabify approves your go-live.
        </p>
      </Card>
    </div>
  );
}
