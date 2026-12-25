/**
 * What must be true before Rehabify switches an HMO's member links on (Admin › HMO partners,
 * careAdmin.approveGoLive). Pure, so the admin page, the server check and tests share one list.
 *
 * Required: the HMO asked, the data agreement is accepted, a signed-off pathway is switched on
 * (a test or demo organisation may run a draft), at least one Rehabify Care clinician is on (every
 * "talk to a person" and escalation reaches one), and the HMO set an escalation contact.
 * Recommended: the HMO's provider network (where in-person and urgent care is pointed).
 */

export type GoLiveFacts = {
  asked: boolean;
  dpaAccepted: boolean;
  /** isTest or isDemo: may run the newest pathway before clinical sign-off */
  testOrDemo: boolean;
  /** The organisation's switched-on pathways, with their latest published, signed-off version */
  pathways: { title: string; publishedVersion: string | null; signedOffBy: string | null }[];
  activeClinicians: number;
  escalation: { name?: string; phone?: string; email?: string } | null;
  providers: number;
};

export type GoLiveCheck = { key: string; label: string; done: boolean; required: boolean; detail: string };

export function goLiveChecks(f: GoLiveFacts): { items: GoLiveCheck[]; ready: boolean; missing: string[] } {
  const signedOff = f.pathways.filter((p) => p.publishedVersion && p.signedOffBy);
  const pathwayDone = signedOff.length > 0 || (f.testOrDemo && f.pathways.length > 0);
  const contact = f.escalation;
  const contactText = contact ? [contact.name, contact.phone, contact.email].filter(Boolean).join(", ") : "";

  const items: GoLiveCheck[] = [
    {
      key: "asked",
      label: "The HMO asked to go live",
      done: f.asked,
      required: true,
      detail: f.asked ? "From their portal, after finishing their set-up." : "They ask from their portal once their set-up is done.",
    },
    {
      key: "agreement",
      label: "Data processing agreement accepted",
      done: f.dpaAccepted,
      required: true,
      detail: f.dpaAccepted ? "Accepted in their portal." : "They accept it in their portal.",
    },
    {
      key: "pathway",
      label: "A signed-off pathway is switched on",
      done: pathwayDone,
      required: true,
      detail:
        f.pathways.length === 0
          ? "No pathway switched on yet. The HMO chooses pathways in their portal."
          : signedOff.length > 0
            ? signedOff.map((p) => `${p.title} ${p.publishedVersion}, signed off by ${p.signedOffBy}`).join("; ")
            : f.testOrDemo
              ? "A draft pathway (allowed: this is a test or demo organisation)."
              : `${f.pathways.map((p) => p.title).join(", ")}: no signed-off version yet. Publish one in Admin › Care pathways after clinical sign-off.`,
    },
    {
      key: "clinicians",
      label: "A Rehabify Care clinician is on",
      done: f.activeClinicians > 0,
      required: true,
      detail:
        f.activeClinicians === 0
          ? "No one is on to answer members. Switch one on from a physiotherapist's record in Admin › Physiotherapists."
          : f.activeClinicians === 1
            ? "1 Care clinician is on. A second one gives cover for leave and sickness."
            : `${f.activeClinicians} Care clinicians are on.`,
    },
    {
      key: "escalation",
      label: "The HMO's escalation contact is set",
      done: !!contact,
      required: true,
      detail: contact ? contactText : "The HMO adds it in their portal settings (a phone number or email for urgent cases).",
    },
    {
      key: "providers",
      label: "Provider network uploaded",
      done: f.providers > 0,
      required: false,
      detail: f.providers > 0 ? "Members can be pointed to the HMO's own facilities." : "Recommended: without it, members are pointed to any nearby hospital.",
    },
  ];
  const missing = items.filter((i) => i.required && !i.done).map((i) => i.label.toLowerCase());
  return { items, ready: missing.length === 0, missing };
}
