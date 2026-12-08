/**
 * Which phone notifications people can switch off, and which notification types fall under each.
 * Shared by the server (helpers/pushNotify.ts) and the settings screen
 * (components/pwa/NotificationSettings.tsx). Plain TypeScript: no Convex imports.
 */

export const PUSH_CATEGORIES = [
  {
    id: "patients",
    label: "New patients and bookings",
    description: "New bookings to accept, patients assigned to you, changes to visits, feedback and pain alerts.",
  },
  { id: "messages", label: "Messages", description: "Chat messages from patients, colleagues and Rehabify." },
  { id: "payments", label: "Payments", description: "Invoices paid, refunds, payment reminders and payouts." },
  {
    id: "account",
    label: "Account and compliance",
    description: "Approval, licence expiry, agreements to sign and news from Rehabify.",
  },
  { id: "reminders", label: "Reminders", description: "Sessions about to start and other reminders." },
  {
    id: "community",
    label: "Community",
    description: "Case of the Week, answers to your questions, and when your answer is marked helpful.",
  },
  {
    id: "celebrations",
    label: "Birthdays and milestones",
    description: "Patients' birthdays, care anniversaries and check-ins due, and wishes from your care team.",
  },
  {
    id: "attendance",
    label: "Clock-in",
    description: "Reminders to clock in and out at your clinic, and your team's arrivals.",
  },
  {
    id: "nudges",
    label: "Tips and reminders",
    description: "A nudge when notes are waiting, a setup step is left or there's something new to try. At most 3 a week.",
  },
] as const;

export type PushCategory = (typeof PUSH_CATEGORIES)[number]["id"];

export const PUSH_CATEGORY_IDS: PushCategory[] = PUSH_CATEGORIES.map((c) => c.id);

/** Notification types that stay in the bell only: things the person just did themselves. */
const BELL_ONLY = new Set([
  "invoice_sent",
  "invitation_created",
  "onboarding_complete",
  "notification_created",
  // Points earned: shown in the bell and on Me, never a phone buzz
  "reward_points",
  // A patient pressed "Done for today" on a home programme (exercisePrograms.finishToday)
  "exercise_day_finished",
]);

const CATEGORY_OF: Record<string, PushCategory> = {
  // New patients and bookings
  appointment_scheduled: "patients",
  appointment_confirmed: "patients",
  appointment_cancelled: "patients",
  appointment_rescheduled: "patients",
  appointment_time_proposed: "patients",
  appointment_time_declined: "patients",
  appointment_feedback: "patients",
  booking_accept_expiring: "patients",
  patient_waiting_in_call: "patients",
  patient_onboarded: "patients",
  patient_inactive: "patients",
  invitation_accepted: "patients",
  referral_assigned: "patients",
  // A referring doctor's patient moved on (contacted, booked, seen...) or a report was shared
  referral_update: "patients",
  exercise_pain_flag: "patients",
  exercise_completed: "patients",
  treatment_plan_accepted: "patients",
  video_call_scheduled: "patients",
  questionnaire_completed: "patients",
  outcome_alert: "patients",
  outcome_feedback: "patients",
  // Messages
  message_received: "messages",
  // Payments
  invoice_created: "payments",
  payment_received: "payments",
  payment_confirmed: "payments",
  payment_reminder: "payments",
  invoice_payment_reminder: "payments",
  payout_completed: "payments",
  payout_failed: "payments",
  payout_due: "payments",
  clinic_plan_renewal: "payments",
  payout_note_due: "payments",
  refund_issued: "payments",
  // Reminders
  appointment_reminder: "reminders",
  session_starting: "reminders",
  // A home-visit physio is on the way: photo, name and the door code (homeVisitSafety.ts)
  visit_on_the_way: "reminders",
  daily_reminder: "reminders",
  exercise_program: "reminders",
  patient_plan: "reminders",
  session_completed: "reminders",
  questionnaire_requested: "reminders",
  questionnaire_reminder: "reminders",
  outcome_check: "reminders",
  self_guided_check_in: "reminders",
  // Community
  community_case: "community",
  community_answer: "community",
  community_helpful: "community",
  // Birthdays and milestones (careMoments.ts)
  care_moment: "celebrations",
  care_moment_digest: "celebrations",
  // Clock-in (clinicAttendance.ts)
  clinic_clock: "attendance",
  clinic_clock_exception: "attendance",
  clinic_clock_missing: "attendance",
  clinic_clock_reminder: "attendance",
  clinic_clock_out_reminder: "attendance",
  clinic_clock_auto_closed: "attendance",
  clinic_clock_corrected: "attendance",
  clinic_clock_enabled: "attendance",
};

/**
 * The category a notification type belongs to, or null for bell-only types.
 * Anything not listed (approvals, licence, agreements, announcements...) is "account".
 */
export function pushCategoryFor(type: string): PushCategory | null {
  if (BELL_ONLY.has(type)) return null;
  if (CATEGORY_OF[type]) return CATEGORY_OF[type];
  if (type.startsWith("treatment_plan_")) return "reminders";
  // Physio nudges (nudges.ts): "nudge_notes_due", "nudge_setup_step"...
  if (type.startsWith("nudge_")) return "nudges";
  return "account";
}

/**
 * What a clinician's lock screen shows instead of the full text, unless they chose "Show patient
 * names on the lock screen" (owner, 1 Dec 2026). Patients' names and details are health data, and
 * a phone's lock screen is public. The bell inside Rehabify always shows everything.
 * Null: nothing about patients in it (account, community, clock-in, nudges...), shown as written.
 */
const LOCK_SCREEN_TEXT: Record<string, { title: string; body: string }> = {
  appointment_scheduled: { title: "New visit booked", body: "Open Rehabify to see who and when." },
  appointment_confirmed: { title: "Visit confirmed", body: "Open Rehabify to see the details." },
  appointment_cancelled: { title: "Visit cancelled", body: "Open Rehabify to see which one." },
  appointment_rescheduled: { title: "Visit moved", body: "Open Rehabify to see the new time." },
  appointment_time_proposed: { title: "New time suggested", body: "Open Rehabify to answer." },
  appointment_time_declined: { title: "Time declined", body: "Open Rehabify to see the details." },
  appointment_feedback: { title: "New visit feedback", body: "Open Rehabify to read it." },
  booking_accept_expiring: { title: "A booking needs your answer", body: "Accept or decline it in Rehabify soon." },
  patient_waiting_in_call: { title: "Your patient is waiting", body: "They're in the video call. Open Rehabify to join." },
  referral_assigned: { title: "New patient referral", body: "Open Rehabify to see the details." },
  referral_update: { title: "Referral update", body: "Open Rehabify to see what's new." },
  exercise_pain_flag: { title: "High pain reported", body: "A patient flagged pain during exercises. Open Rehabify to see who." },
  exercise_completed: { title: "Exercises done", body: "A patient finished their exercises. Open Rehabify to see." },
  patient_inactive: { title: "A patient has gone quiet", body: "Open Rehabify to see who might need a check-in." },
  session_starting: { title: "Session starting soon", body: "Open Rehabify to see the details and join." },
  appointment_reminder: { title: "Visit coming up", body: "Open Rehabify to see the details." },
  visit_on_the_way: { title: "Home visit update", body: "Open Rehabify to see the details." },
  care_moment: { title: "A care moment today", body: "Open Rehabify to see it." },
  care_moment_digest: { title: "Care moments this week", body: "Open Rehabify to see them." },
  payment_received: { title: "Payment received", body: "Open Rehabify to see the details." },
  payment_confirmed: { title: "Payment confirmed", body: "Open Rehabify to see the details." },
};

const LOCK_SCREEN_BY_CATEGORY: Partial<Record<PushCategory, { title: string; body: string }>> = {
  patients: { title: "Patient update", body: "Open Rehabify to see what's new." },
  reminders: { title: "Reminder", body: "Open Rehabify to see the details." },
  celebrations: { title: "A care moment", body: "Open Rehabify to see it." },
  payments: { title: "Payment update", body: "Open Rehabify to see the details." },
  messages: { title: "New message", body: "Open Rehabify to read and reply." },
};

export function lockScreenText(type: string, category: PushCategory | null): { title: string; body: string } | null {
  if (isSafetyType(type)) return null; // safety alerts must say exactly what's wrong
  return LOCK_SCREEN_TEXT[type] ?? (category ? LOCK_SCREEN_BY_CATEGORY[category] ?? null : null);
}

/** Sent even during quiet hours: missing these costs a patient or a session. */
export const URGENT_PUSH_TYPES = new Set([
  "booking_accept_expiring",
  "patient_waiting_in_call",
  "session_starting",
  "exercise_pain_flag",
  "visit_on_the_way",
]);

/**
 * Home-visit safety (homeVisitSafety.ts): "Are you OK?" and the care team's alerts. Always pushed,
 * whatever the person switched off and even in quiet hours.
 */
export function isSafetyType(type: string): boolean {
  return type.startsWith("safety_");
}

export type QuietHours = { start: string; end: string };

export const DEFAULT_QUIET_HOURS: QuietHours = { start: "22:00", end: "07:00" };

/** True if "HH:MM" `now` falls inside quiet hours (which may run past midnight). */
export function inQuietHours(now: string, quiet: QuietHours): boolean {
  if (quiet.start === quiet.end) return false;
  return quiet.start < quiet.end ? now >= quiet.start && now < quiet.end : now >= quiet.start || now < quiet.end;
}
