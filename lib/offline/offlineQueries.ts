/**
 * The only Convex queries whose answers may be saved on a phone for offline use (encrypted,
 * lib/offline/vault.ts). Anything not listed is never saved. Keep it to what people need offline:
 * who they are, their patients and records, appointments and programmes. Never money, chat,
 * notifications or admin data.
 *
 * `key` picks the arguments that identify the answer when others change with time (e.g. "now"
 * rounded to the hour), so the saved copy is still found later offline.
 */
type Args = Record<string, unknown>;
export type OfflineQueryRule = { key?: (args: Args) => Args };

const same: OfflineQueryRule = {};
const withoutNow: OfflineQueryRule = {
  key: (args) => Object.fromEntries(Object.entries(args).filter(([name]) => name !== 'now')),
};
// The clinic list asks for visits from (or before) today's midnight, which moves every day:
// keyed by side only, so yesterday's saved copy is still found offline. A week keeps its dates.
const clinicAppointmentsKey: OfflineQueryRule = {
  key: (args) =>
    args.startDate !== undefined && args.endDate !== undefined
      ? args
      : { side: args.startDate !== undefined ? 'today-on' : 'before-today', limit: args.limit ?? null },
};

export const OFFLINE_QUERIES: Record<string, OfflineQueryRule> = {
  // Who you are and what you may open (portal gates)
  'users:getMyUser': same,
  'physioSetup:getMySetupStatus': same,
  'physioSpaces:getMySpaces': same, // clinic or My practice: names and a count only
  'clinicTools:getMyClinicAccess': same,
  'accountApproval:getStatus': same,
  'users:myPolicyConsents': same,
  'patients:getMyCareHome': same,

  // Physio: home
  'clinics:getMyClinicInfo': same,
  'patients:getDashboardStats': same,
  'patients:getMyPatients': same,
  'physioCare:getNeedsAttention': withoutNow,
  'physioCare:getRecentCheckIns': same,
  'appointments:getMyAppointments': same,
  'rehabifyFollowUps:getMyBookingRequests': same,

  // Physio: patients and a patient's record
  'physioCare:getCompletedCare': same,
  'patientInvitations:getMyPatientInvitations': same,
  'physioCare:getPatientWorkspace': withoutNow,
  'physioCare:getClinicalNotes': same,
  'physioCare:getVisitDraft': same, // the plan written for a visit, to finalise without internet
  'physioCare:getClinicalNoteMeasures': same,
  'exercisePrograms:patientPlanForCareTeam': same,
  // Care plans offline (Phase 4): the plan's history, and the physio's plan templates to start from
  'physioCare:getCarePlanHistory': same,
  'physioCare:listCarePlanTemplates': same,
  'careCircle:getPatientCareCircleForStaff': same,
  'outcomes:getPatientOutcomes': same,
  'questionnaires:forPatient': same,
  'questionnaires:seriesForPatient': same,

  // Physio: appointments
  // Home programmes offline (Phase 4): the patient's programmes, the exercise library to pick
  // from, and who's sending. Not the clinic's programme allowance: it carries prices.
  'exercisePrograms:listForPatient': same,
  'exerciseLibrary:listLibrary': same,
  'queries:getCurrentUser': same,

  'patients:getMyPatientOptions': same,
  'recurringAppointments:getRecurringSeries': same,

  // Clinic portal
  'clinicTools:getClinicConsolidatedDashboard': same,
  'clinicTools:getClinicFollowUpQueue': same,
  'clinicTools:getClinicNavCounts': same,
  'clinicTools:getClinicSetupProgress': same,
  'clinicInventory:getInventoryAlerts': same,
  'clinics:getClinicPatients': same,
  'clinicTools:getClinicRehabifyReferrals': same,
  'clinicTools:getClinicClinicianOptions': same,
  'clinics:getClinicAppointments': clinicAppointmentsKey,
  'clinicTools:getClinicSetupDetails': same,
  'clinicTools:getClinicBookingRequests': same,

  // Patient portal
  'exercisePrograms:listMine': same,
  'treatmentPlans:getPatientActivePlan': same,
  'treatmentPlans:getPatientTreatmentPlans': same, // My care plan: earlier plans
  'treatmentPlans:getExerciseCompletionMap': same,
  'appointments:getPatientAppointments': same,
  'rehabifyFollowUps:getMyBookingsAwaitingPhysio': same,
  'physioCare:getMyCheckIns': same, // The daily check-in card (check-ins can be sent offline)
};

export function offlineRuleFor(functionName: string): OfflineQueryRule | undefined {
  return Object.prototype.hasOwnProperty.call(OFFLINE_QUERIES, functionName) ? OFFLINE_QUERIES[functionName] : undefined;
}
