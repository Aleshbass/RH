/**
 * What a member reads before starting a Rehabify Care check, and the consents they give.
 * [LEGAL REVIEW] Draft wording for counsel. Bump MEMBER_NOTICE_VERSION whenever the text changes:
 * consents are recorded against it (careConsents.version). No imports, so Convex can use it.
 */
export const MEMBER_NOTICE_VERSION = "member-notice-draft-2026-12-17";

export const MEMBER_NOTICE = {
  title: "Before you start",
  points: [
    "Joy is an AI guide, not a clinician. She asks questions and shows you what to tap. She never diagnoses you or decides your care.",
    "Your care level is decided by fixed rules that licensed physiotherapists wrote and signed off. You can ask for a person at any step.",
    "We collect your answers, your phone number and the year you were born, to work out the right care for you and to follow up.",
    "Rehabify clinicians see your answers. Your HMO sees totals only, and your outcome only if you agree below.",
    "We keep your records as required for health records in Nigeria. You can ask for a copy, ask us to correct or delete them, or withdraw a consent at any time by messaging Rehabify.",
    "If this is an emergency, call Rehabify on 0806 152 5811 or go to the nearest hospital now.",
  ],
} as const;

export type MemberConsentKey = "health_data" | "share_with_clinician" | "share_outcome_with_hmo" | "whatsapp_followup";

export const MEMBER_CONSENTS: { key: MemberConsentKey; label: string; required: boolean }[] = [
  { key: "health_data", label: "I agree that Rehabify can use the health information I give for my care.", required: true },
  { key: "share_with_clinician", label: "I agree that a Rehabify clinician can see my answers and contact me.", required: true },
  // Owner decision pending: off by default
  { key: "share_outcome_with_hmo", label: "Share a short summary of my outcome with my HMO (optional).", required: false },
  { key: "whatsapp_followup", label: "Joy can check in with me on WhatsApp about my recovery (optional).", required: false },
];
