"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Loader2 } from "@/components/icons";
import { useHmoOrg } from "@/components/hmo/HmoShell";
import { hmoRefs, errorText } from "@/components/hmo/refs";
import { Card, PageTitle, btnPrimary } from "@/components/hmo/ui";
import type { Id } from "@/convex/_generated/dataModel";

/** Portal › Pathways: switch on the published (clinically signed-off) pathways for your members. */
export default function HmoPathwaysPage() {
  const org = useHmoOrg();
  const pathways = useQuery(hmoRefs.listPathways, { orgId: org.orgId });
  const save = useMutation(hmoRefs.setEnabledPathways);
  const [chosen, setChosen] = useState<Set<Id<"pathways">>>(new Set());
  const [busy, setBusy] = useState(false);
  const isAdmin = org.myRole === "hmo_admin";

  useEffect(() => {
    if (pathways) setChosen(new Set(pathways.filter((p) => p.enabled).map((p) => p.id)));
  }, [pathways]);

  return (
    <div className="space-y-4">
      <PageTitle
        title="Care pathways"
        lead="Each pathway is a guided check written and signed off by licensed physiotherapists. Only signed-off versions appear here. Start with one."
      />
      <Card>
        {pathways === undefined ? (
          <Loader2 className="h-5 w-5 animate-spin text-rh-ink/50" />
        ) : pathways.length === 0 ? (
          <p className="text-[15px] leading-relaxed text-rh-ink/70">
            No pathway has finished clinical sign-off yet. Rehabify will add the first one here as soon as it&apos;s signed off, and we&apos;ll let
            you know.
          </p>
        ) : (
          <div className="space-y-3">
            {pathways.map((p) => (
              <label key={p.id} className="flex cursor-pointer items-start gap-3 rounded-2xl bg-rh-canvas p-4">
                <input
                  type="checkbox"
                  className="mt-1 h-5 w-5 accent-rh-ink"
                  disabled={!isAdmin}
                  checked={chosen.has(p.id)}
                  onChange={(e) =>
                    setChosen((s) => {
                      const next = new Set(s);
                      if (e.target.checked) next.add(p.id);
                      else next.delete(p.id);
                      return next;
                    })
                  }
                />
                <span>
                  <span className="font-semibold">{p.title}</span>
                  <span className="ml-2 text-xs text-rh-ink/55">version {p.version}</span>
                  {p.description && <span className="mt-1 block text-sm text-rh-ink/70">{p.description}</span>}
                </span>
              </label>
            ))}
            {isAdmin && (
              <button
                type="button"
                className={btnPrimary}
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await save({ orgId: org.orgId, pathwayIds: [...chosen] });
                    toast.success("Pathways saved");
                  } catch (e) {
                    toast.error(errorText(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Save
              </button>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
