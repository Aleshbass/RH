/**
 * Physio nudges (owner, 1 Dec 2026): short, friendly phone notifications that bring a physio back
 * for the one thing that moves them forward right now: finish setup, add a first patient, write up
 * notes, send a first home programme, or come back after a quiet spell. Like a fitness app's
 * nudges: one at a time, never pushy, and they stop as soon as the thing is done.
 *
 * Shared by the engine (convex/nudges.ts) and the admin page. Plain TypeScript, no Convex imports.
 *
 * Copy rules (checked by checkNudgeCopy for every AI draft and admin edit):
 * - title up to 45 characters, body up to 120
 * - only the placeholders {firstName}, {visits} ("2 visits") and {step} ("Set your working hours")
 * - never a patient's name, a condition, money, or clinical advice (lock screens are public)
 */

export const NUDGE_KEYS = ["notes_due", "setup_step", "add_first_patient", "first_programme", "come_back"] as const;
export type NudgeKey = (typeof NUDGE_KEYS)[number];

export type NudgeDef = {
  key: NudgeKey;
  /** For the admin page */
  label: string;
  /** What it's for, in a line (also given to the AI) */
  purpose: string;
  /** No repeat of this nudge to the same physio for this long */
  coolDownDays: number;
  /** At most this many of this nudge to one physio, ever (setup steps count per step) */
  maxTotal: number;
  /** Local sending hour; notes go in the afternoon, when the day's visits are done */
  hour: number;
  /** Placeholders this nudge can fill */
  placeholders: NudgePlaceholder[];
};

export type NudgePlaceholder = "firstName" | "visits" | "step";

export const NUDGE_DEFS: Record<NudgeKey, NudgeDef> = {
  notes_due: {
    key: "notes_due",
    label: "Notes to write",
    purpose: "A visit in the last two days has no clinical note yet. Encourage writing it while it's fresh.",
    coolDownDays: 1,
    maxTotal: 1000,
    hour: 16,
    placeholders: ["firstName", "visits"],
  },
  setup_step: {
    key: "setup_step",
    label: "Finish setting up",
    purpose: "Their account setup has a step left (photo and bio, working hours, payout account...). Encourage the next step.",
    coolDownDays: 3,
    maxTotal: 4,
    hour: 10,
    placeholders: ["firstName", "step"],
  },
  add_first_patient: {
    key: "add_first_patient",
    label: "Add a first patient",
    purpose: "Approved, but no patients on Rehabify yet. Encourage adding one patient they already treat.",
    coolDownDays: 4,
    maxTotal: 4,
    hour: 10,
    placeholders: ["firstName"],
  },
  first_programme: {
    key: "first_programme",
    label: "Send a first home programme",
    purpose: "They have patients but have never sent a home exercise programme. Encourage building one from the 3D library.",
    coolDownDays: 7,
    maxTotal: 3,
    hour: 10,
    placeholders: ["firstName"],
  },
  come_back: {
    key: "come_back",
    label: "Come back",
    purpose: "Not seen on Rehabify for 7 to 30 days. A warm, low-pressure reason to open the app.",
    coolDownDays: 7,
    maxTotal: 1000,
    hour: 10,
    placeholders: ["firstName"],
  },
};

/** Checked in this order; the first that applies is the one sent. */
export const NUDGE_PRIORITY: NudgeKey[] = ["notes_due", "setup_step", "add_first_patient", "first_programme", "come_back"];

export type NudgeCopy = { title: string; body: string };

/** Ready to use from day one (approved by default); admins add, retire and draft more with AI. */
export const STARTER_COPY: Record<NudgeKey, NudgeCopy[]> = {
  notes_due: [
    { title: "Your notes are waiting", body: "{visits} from the last two days need a note. Five minutes now saves your evening." },
    { title: "Close the loop, {firstName}", body: "Write up {visits} while the session is fresh, and your records are done." },
    { title: "Two minutes, then you're done", body: "{visits} still need a note. Scribe or a template makes it quick." },
  ],
  setup_step: [
    { title: "One step from taking bookings", body: "Next up: {step}. It takes about two minutes." },
    { title: "Almost there, {firstName}", body: "{step} is next on your list. Pick up where you left off." },
    { title: "Finish setting up today", body: "Patients can find and book you once your setup is done. Next: {step}." },
  ],
  add_first_patient: [
    { title: "Bring your first patient on board", body: "Add someone you already see. Their exercises and reminders go straight to their phone." },
    { title: "Start with one patient, {firstName}", body: "Add one person you're treating this week. They join from a WhatsApp link, no email needed." },
    { title: "Your patient list is ready", body: "Adding a patient takes under a minute. Try it with someone you saw today." },
  ],
  first_programme: [
    { title: "Send your first home programme", body: "Pick exercises from the 3D library. Your patient gets videos and reminders on their phone." },
    { title: "Help them keep going at home", body: "Build a home programme in a few taps, then see who did their exercises today." },
  ],
  come_back: [
    { title: "Your patients are still moving", body: "See who did their exercises this week and who could use a word from you." },
    { title: "We kept your spot, {firstName}", body: "Everything is where you left it. Two minutes to catch up?" },
    { title: "Quick check-in?", body: "Open Rehabify to see what's new with your patients and bookings." },
  ],
};

export const TITLE_MAX = 45;
export const BODY_MAX = 120;
const PLACEHOLDER_RE = /\{([a-zA-Z]+)\}/g;
// Lock screens are public, and nudges never give clinical advice or talk money
const BANNED = /\b(diagnos\w*|treat(ment)?s?\b|cure\w*|pain|guarantee\w*|earn\w*|money|naira|₦|AI|artificial intelligence|urgent|last chance)\b/i;
const EMOJI = /\p{Extended_Pictographic}/u;

/** Why a title/body can't be used for this nudge, or null when it's fine. */
export function checkNudgeCopy(key: NudgeKey, copy: NudgeCopy): string | null {
  const title = copy.title.trim();
  const body = copy.body.trim();
  if (!title || !body) return "Write a title and a message.";
  if (title.length > TITLE_MAX) return `Keep the title to ${TITLE_MAX} characters (it's ${title.length}).`;
  if (body.length > BODY_MAX) return `Keep the message to ${BODY_MAX} characters (it's ${body.length}).`;
  const allowed = new Set<string>(NUDGE_DEFS[key].placeholders);
  for (const text of [title, body]) {
    for (const match of text.matchAll(PLACEHOLDER_RE)) {
      if (!allowed.has(match[1])) return `{${match[1]}} can't be used here. Allowed: ${[...allowed].map((p) => `{${p}}`).join(", ")}.`;
    }
  }
  if (BANNED.test(`${title} ${body}`)) return "Leave out clinical words, money and pressure words (pain, treatment, earn, urgent...).";
  if (EMOJI.test(`${title} ${body}`)) return "No emoji: keep it plain.";
  return null;
}

/** "1 visit" / "3 visits" */
export function visitsText(count: number) {
  return `${count} ${count === 1 ? "visit" : "visits"}`;
}

/** The copy with its placeholders filled; a missing first name drops the ", {firstName}" cleanly. */
export function fillNudgeCopy(copy: NudgeCopy, values: Partial<Record<NudgePlaceholder, string>>): NudgeCopy {
  const fill = (text: string) => {
    let out = text;
    if (!values.firstName) out = out.replace(/,\s*\{firstName\}/g, "").replace(/\{firstName\},?\s*/g, "");
    out = out.replace(PLACEHOLDER_RE, (whole, name: string) => values[name as NudgePlaceholder] ?? whole);
    out = out.replace(/\s+/g, " ").trim();
    return out.charAt(0).toUpperCase() + out.slice(1);
  };
  return { title: fill(copy.title), body: fill(copy.body) };
}

/** A setup step as it reads inside a sentence: "Add a photo and short bio" → "add a photo and short bio" */
export function stepText(title: string) {
  return title ? title.charAt(0).toLowerCase() + title.slice(1) : "the next step";
}
