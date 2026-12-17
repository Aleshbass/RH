"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Block } from "@/components/legal/PolicyPage";
import { useHmoOrg } from "@/components/hmo/HmoShell";
import { hmoRefs, errorText } from "@/components/hmo/refs";
import { Card, PageTitle, btnPrimary } from "@/components/hmo/ui";
import { HMO_DPA, HMO_TERMS } from "@/lib/care/hmoAgreements";
import type { LegalDocument } from "@/lib/legal/types";

/** Portal › Agreement: the partner terms and data processing agreement, accepted by an admin. */
export default function HmoAgreementPage() {
  const org = useHmoOrg();
  const router = useRouter();
  const accept = useMutation(hmoRefs.acceptAgreements);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);

  return (
    <div className="space-y-4">
      <PageTitle title="Partner terms and data agreement" lead="Read both, then accept them for your organisation. Only an admin can accept." />
      <Doc doc={HMO_TERMS} />
      <Doc doc={HMO_DPA} />
      <Card>
        {org.dpaAccepted ? (
          <p className="text-[15px] font-semibold">Accepted for {org.name} (version {org.dpaVersion}).</p>
        ) : org.myRole !== "hmo_admin" ? (
          <p className="text-[15px] text-rh-ink/70">Ask your organisation&apos;s admin to accept these.</p>
        ) : (
          <div className="space-y-4">
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1 h-5 w-5 accent-rh-ink" />
              <span className="text-[15px] leading-relaxed">
                I accept the Rehabify Care Partner Terms and the Data Processing Agreement on behalf of {org.name}, and I&apos;m authorised to do so.
              </span>
            </label>
            <button
              type="button"
              disabled={!agree || busy}
              className={btnPrimary}
              onClick={async () => {
                setBusy(true);
                try {
                  await accept({ orgId: org.orgId, termsVersion: HMO_TERMS.version, dpaVersion: HMO_DPA.version });
                  toast.success("Accepted. Next, set up your profile.");
                  router.push(`/hmo/${org.orgId}`);
                } catch (e) {
                  toast.error(errorText(e));
                  setBusy(false);
                }
              }}
            >
              Accept for {org.name}
            </button>
          </div>
        )}
      </Card>
    </div>
  );
}

function Doc({ doc }: { doc: LegalDocument }) {
  return (
    <Card title={doc.title} lead={`${doc.effectiveDate} · version ${doc.version}`}>
      <div className="prose prose-sm max-w-none space-y-3 text-[15px] leading-relaxed text-rh-ink/80">
        {doc.intro.map((b, i) => (
          <Block key={`i${i}`} block={b} />
        ))}
        {doc.sections.map((s) => (
          <div key={s.title} className="space-y-2">
            <h3 className="text-base font-bold text-rh-ink">{s.title}</h3>
            {s.blocks.map((b, i) => (
              <Block key={i} block={b} />
            ))}
          </div>
        ))}
      </div>
    </Card>
  );
}
