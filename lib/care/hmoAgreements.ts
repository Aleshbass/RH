/**
 * The HMO partner terms and data processing agreement an HMO admin accepts in the portal
 * (Rehabify Care, build prompt P4). [LEGAL REVIEW] Placeholder drafts for counsel to finalise:
 * nothing here is final wording. Bump the version whenever the text changes, so acceptance is
 * recorded against the exact version (careConsents + organisations.dpaVersion).
 */
import { p, ul, type LegalDocument } from "../legal/types";
import { HMO_DPA_VERSION, HMO_TERMS_VERSION } from "./legalVersions";

export const HMO_TERMS: LegalDocument = {
  title: "Rehabify Care Partner Terms (draft)",
  effectiveDate: "Draft, 17 December 2026",
  version: HMO_TERMS_VERSION,
  intro: [
    p("**[LEGAL REVIEW] Draft for counsel. Not final wording.**"),
    p("These terms apply between Rehabify Health and the health maintenance organisation (HMO) named in the portal when it uses Rehabify Care."),
  ],
  sections: [
    {
      title: "1. The service",
      blocks: [
        p("Rehabify Care gives the HMO's members a video-guided rehabilitation check. Fixed rules signed off by licensed physiotherapists decide whether a member gets a self-guided care plan, care from a Rehabify physiotherapist, or urgent medical advice. Members can ask for a person at any step."),
        p("Rehabify provides clinical care through physiotherapists licensed by the Medical Rehabilitation Therapists Board of Nigeria. Joy, the guide members meet, is an AI and never decides a member's care level."),
      ],
    },
    {
      title: "2. Pilots and pricing",
      blocks: [p("The pilot's member group, member cap, dates and pricing are the commercial terms agreed at approval and shown in the portal. Changes need both parties' written agreement.")],
    },
    {
      title: "3. The HMO's responsibilities",
      blocks: [
        ul(
          "Share member information with Rehabify only where the HMO is allowed to, and keep it accurate.",
          "Give portal access only to staff who need it, and remove it when they leave.",
          "Distribute member links only to the members they were made for.",
          "Tell Rehabify promptly about any suspected misuse of the portal or links."
        ),
      ],
    },
    {
      title: "4. What the HMO sees",
      blocks: [p("The HMO sees totals and Rehabify IDs. It does not see members' answers, notes or names unless a member agrees to share their outcome with the HMO.")],
    },
    {
      title: "5. Emergencies",
      blocks: [p("Rehabify Care is not an emergency service. Members whose answers suggest an emergency are told to call Rehabify on 0806 152 5811 or go to the nearest hospital, and a Rehabify clinician is alerted.")],
    },
    {
      title: "6. Ending the partnership",
      blocks: [p("Either party may end the partnership with 30 days' written notice. Members already in care finish their programme or are handed over safely.")],
    },
  ],
};

export const HMO_DPA: LegalDocument = {
  title: "Data Processing Agreement (draft)",
  effectiveDate: "Draft, 17 December 2026",
  version: HMO_DPA_VERSION,
  intro: [
    p("**[LEGAL REVIEW] Draft for counsel. Not final wording.** Counsel to confirm the controller and processor roles under the Nigeria Data Protection Act 2023 for each kind of data below."),
  ],
  sections: [
    {
      title: "1. Data the HMO shares",
      blocks: [
        p("Roster data: the member's HMO ID, phone number and, optionally, name, date of birth, plan and cover end date. Rehabify uses it only to verify members, open their care and follow up with them."),
      ],
    },
    {
      title: "2. Data members give Rehabify",
      blocks: [
        p("Members' answers, consents and care records are collected by Rehabify for their care. They are seen by Rehabify clinicians. The HMO receives totals, and a member's outcome summary only if that member consents."),
      ],
    },
    {
      title: "3. Security",
      blocks: [
        ul(
          "Access to portal and clinical data is limited by role and recorded in an audit log.",
          "Member links and sign-in codes are stored only as one-way hashes.",
          "Video and AI voice providers never receive member data: videos are pre-recorded and the same for everyone."
        ),
      ],
    },
    {
      title: "4. Sub-processors",
      blocks: [p("Rehabify keeps a list of its sub-processors (hosting, messaging, email, video) and tells the HMO before adding one that receives roster data.")],
    },
    {
      title: "5. Breaches",
      blocks: [p("Rehabify will tell the HMO without undue delay, and within 48 hours, of a personal data breach affecting roster data, so both parties can meet the 72-hour notification duty to the Nigeria Data Protection Commission.")],
    },
    {
      title: "6. Retention and deletion",
      blocks: [p("Roster data is kept while the partnership lasts and deleted within 30 days after it ends, unless a member is in care. Clinical records follow Rehabify's clinical retention policy.")],
    },
    {
      title: "7. Members' rights",
      blocks: [p("Each party helps the other answer members' requests to access, correct, delete or move their data, and to object to automated decisions. Members can always ask a clinician to review their result.")],
    },
  ],
};
