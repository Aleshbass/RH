import { z } from "zod";
import { actorSchema, authenticatedJson, errorResponse, success } from "@/lib/joy-integration/http";
import { callJoyConvexGateway } from "@/lib/joy-integration/convex-gateway";
import { assertJoyActorPersona } from "@/lib/joy-integration/operationPersona";

export const runtime = "nodejs";

const schema = z.object({
  operation: z.enum([
    "physio_work_summary", "physio_update_availability", "physio_session_note", "physio_visit_event", "physio_message_patient", "physio_feedback_request",
    "family_resolve", "family_grant", "family_update_grant", "family_revoke_grant", "family_care_summary", "change_physio_request",
    "admin_patient", "admin_physio", "admin_finance_summary", "admin_escalation", "admin_verify_physio", "admin_reassign",
    // Additive (Oct 2026), patient persona; payloads documented in convex/joyOperations.ts:
    // consents at the first chat (Terms, Privacy, health information, channel "whatsapp") and
    // whether the patient has Flex Max (Joy reminders and support).
    "patient_consent_status", "patient_record_consents", "patient_recovery_plan",
    // Additive (Nov 2026): link this WhatsApp number to a website account with an emailed code
    "patient_link_request", "patient_link_confirm",
    // Additive (Nov 2026): home-visit areas by city
    "service_areas",
    // Additive (Nov 2026): answers from the WhatsApp sign-up form
    "patient_update_profile",
    // Additive (Nov 2026): the exercise programme on WhatsApp, and DONE replies to reminders
    "patient_programme", "patient_log_exercise",
    // Additive (Nov 2026): the patient asked Joy for a person; admins are alerted
    "patient_request_callback",
    // Additive (15 Nov 2026): booking for someone they care for (a managed care-circle profile)
    "patient_add_cared_for",
    // Additive (Nov 2026): a pain and progress check-in from WhatsApp
    "patient_check_in",
    // Additive (Nov 2026): a question about the exercise plan, into the physio's Messages
    "patient_ask_physio",
    // Additive (Nov 2026): move a paid booking from WhatsApp
    "patient_reschedule_booking",
    // Additive (10 Nov 2026): patients already in care (connect code, care summary)
    "patient_connect", "patient_care_summary", "patient_message_physio", "patient_request_visit",
    // Additive (17 Nov 2026): Joy sent a care message (counts the patient for their physio's plan)
    "patient_joy_message_sent",
    // Additive (1 Dec 2026): "not me" to Joy's own invite to a clinic's new patient
    "patient_invite_declined",
    // Additive (17 Dec 2026): Rehabify Care "Verify with WhatsApp"
    "care_verify",
    // Additive (18 Dec 2026): STOP to Joy's Rehabify Care check-in messages
    "care_stop",
    // Additive (22 Dec 2026): a Rehabify Care member's message to Joy (fixed answers or a clinician)
    "care_member_message",
    // Additive (11 Dec 2026): Joy Wellbeing for direct Rehabify users (convex/wellbeing.ts)
    "wellbeing_status", "wellbeing_update",
    "wellbeing_programmes", "wellbeing_screening_form", "wellbeing_screening_submit", "wellbeing_enrol", "wellbeing_programme_action",
  ]),
  actor: actorSchema,
  data: z.record(z.string(), z.unknown()).default({}),
  mutation: z.boolean().default(false),
}).strict();

const mutations = new Set([
  "physio_update_availability", "physio_session_note", "physio_visit_event", "physio_message_patient", "physio_feedback_request",
  "family_grant", "family_update_grant", "family_revoke_grant", "change_physio_request", "admin_escalation", "admin_verify_physio", "admin_reassign",
  "patient_record_consents", "patient_link_request", "patient_link_confirm", "patient_update_profile",
  "patient_log_exercise", "patient_request_callback", "patient_add_cared_for", "patient_check_in", "patient_ask_physio",
  "patient_reschedule_booking", "patient_connect", "patient_message_physio", "patient_request_visit",
  "patient_joy_message_sent", "patient_invite_declined", "care_verify", "care_stop", "care_member_message", "wellbeing_update",
  "wellbeing_screening_submit", "wellbeing_enrol", "wellbeing_programme_action",
]);

export async function POST(request: Request) {
  let requestId = request.headers.get("X-Request-Id") ?? "unknown";
  try {
    const authenticated = await authenticatedJson(request, schema); requestId = authenticated.requestId;
    const isMutation = mutations.has(authenticated.data.operation);
    const operationData = authenticated.data.data ?? {};
    if (isMutation !== authenticated.data.mutation) throw new Error("Operation mutation flag is invalid");
    assertJoyActorPersona(authenticated.data.operation, authenticated.data.actor);
    // Convex sends patient-facing messages (physio.patient_message) itself, so the
    // direct gateway path and this route deliver them the same way.
    const result = await callJoyConvexGateway(isMutation ? "operational_mutation" : "operational_query", {
      operation: authenticated.data.operation, data: { ...operationData, actor: authenticated.data.actor }, request_id: requestId,
    });
    return success(requestId, result);
  } catch (error) { return errorResponse(requestId, error); }
}
