/**
 * Clinic reports by clinician, service and referral source (owner, 4 Dec 2026), for any period
 * up to six months, each downloadable as a spreadsheet: visits booked, attended, missed and
 * cancelled, what the visits brought in, new patients, and where new patients came from.
 */
import { ConvexError, v } from "convex/values";
import { query } from "./helpers/spaceServer";
import type { Doc, Id } from "./_generated/dataModel";
import { getClinicMemberOrNull } from "./clinicTools";
import { visitValues } from "./clinicMoney";
import { routesOf } from "./helpers/referralRoutes";

const DAY = 24 * 60 * 60 * 1000;
const MAX_VISITS = 4000;
const toNaira = (kobo: number) => Math.round(kobo) / 100;

/** Where a patient came from, in words: what they told the clinic, else how they were added. */
function sourceLabel(rel: Doc<"patientPhysiotherapistRelationships">, profile: Doc<"patientProfiles"> | null, route: string | undefined) {
  if (route) return route;
  if (profile?.referralSource) return profile.referralSource;
  switch (rel.source) {
    case "rehabify_referral":
      return "Rehabify";
    case "referred":
      return rel.referredBy ? `Referred by ${rel.referredBy}` : "Referred by a doctor or hospital";
    case "joy_whatsapp":
      return "Joy on WhatsApp";
    case "marketplace":
    case "booking_link":
      return "Online booking";
    default:
      return "Not recorded";
  }
}

export const getDetailedReport = query({
  args: { from: v.number(), to: v.number() },
  handler: async (ctx, { from, to }) => {
    const member = await getClinicMemberOrNull(ctx, "reports");
    if (!member) return null;
    const { clinic } = member;
    if (!(to > from)) throw new ConvexError("Pick a start and an end.");
    if (to - from > 186 * DAY) throw new ConvexError("Pick up to six months at a time.");

    const visitsAll = await ctx.db
      .query("appointments")
      .withIndex("by_clinic_id_and_time", (q) => q.eq("clinicId", clinic._id).gte("startTime", from).lt("startTime", to))
      .take(MAX_VISITS + 1);
    const truncated = visitsAll.length > MAX_VISITS;
    const visits = visitsAll.slice(0, MAX_VISITS).filter((a) => !a.isRecordOnly);
    const attended = visits.filter((a) => a.status === "completed");
    const values = await visitValues(ctx, clinic, attended);

    const names = new Map<string, string>();
    const nameOf = async (id: Id<"users">) => {
      if (!names.has(id)) {
        const u = await ctx.db.get(id);
        names.set(id, u ? `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || "Unknown" : "Unknown");
      }
      return names.get(id)!;
    };

    // New patients: care at this clinic that started in the period
    const rels = (await ctx.db.query("patientPhysiotherapistRelationships").withIndex("by_clinic", (q) => q.eq("clinicId", clinic._id)).collect()).filter(
      (r) => r.startDate >= from && r.startDate < to && r.physiotherapistId !== clinic.ownerId
    );
    const firstRelByPatient = new Map<string, Doc<"patientPhysiotherapistRelationships">>();
    for (const rel of rels.sort((a, b) => a.startDate - b.startDate)) if (!firstRelByPatient.has(rel.patientId)) firstRelByPatient.set(rel.patientId, rel);

    // By clinician
    const byClinician = new Map<string, { booked: number; attended: number; noShows: number; cancelled: number; valueKobo: number; newPatients: number; patients: Set<string> }>();
    const row = (id: string) => {
      if (!byClinician.has(id)) byClinician.set(id, { booked: 0, attended: 0, noShows: 0, cancelled: 0, valueKobo: 0, newPatients: 0, patients: new Set() });
      return byClinician.get(id)!;
    };
    for (const visit of visits) {
      const r = row(visit.physiotherapistId);
      r.booked++;
      if (visit.status === "completed") {
        r.attended++;
        r.valueKobo += values.get(visit._id)?.kobo ?? 0;
        r.patients.add(visit.patientId);
      } else if (visit.status === "no_show") r.noShows++;
      else if (visit.status === "cancelled_by_patient" || visit.status === "cancelled_by_therapist") r.cancelled++;
    }
    for (const rel of firstRelByPatient.values()) row(rel.physiotherapistId).newPatients++;

    const clinicians = [];
    for (const [id, r] of byClinician) {
      if (id === clinic.ownerId && r.booked === 0) continue;
      clinicians.push({
        clinicianId: id,
        name: await nameOf(id as Id<"users">),
        booked: r.booked,
        attended: r.attended,
        noShows: r.noShows,
        cancelled: r.cancelled,
        attendanceRate: r.attended + r.noShows > 0 ? Math.round((r.attended / (r.attended + r.noShows)) * 100) : null,
        patientsSeen: r.patients.size,
        newPatients: r.newPatients,
        valueNaira: toNaira(r.valueKobo),
      });
    }

    // By service
    const byService = new Map<string, { attended: number; valueKobo: number }>();
    for (const visit of attended) {
      const key = visit.serviceType || "Visit";
      const s = byService.get(key) ?? { attended: 0, valueKobo: 0 };
      s.attended++;
      s.valueKobo += values.get(visit._id)?.kobo ?? 0;
      byService.set(key, s);
    }

    // By referral source (new patients)
    const bySource = new Map<string, { patients: number; attendedVisits: number }>();
    // The saved referral route wins over what a form or the care link says (referralRoutes.ts)
    const routeNames = new Map((await routesOf(ctx, { clinicId: clinic._id })).map((r) => [r._id as string, r.name]));
    const routeOfPatient = new Map(
      (await ctx.db.query("referralRoutePatients").withIndex("by_clinic", (q) => q.eq("clinicId", clinic._id)).collect()).map((l) => [l.patientId as string, routeNames.get(l.routeId)])
    );
    const attendedByPatient = new Map<string, number>();
    for (const visit of attended) attendedByPatient.set(visit.patientId, (attendedByPatient.get(visit.patientId) ?? 0) + 1);
    for (const rel of firstRelByPatient.values()) {
      const profile = await ctx.db.query("patientProfiles").withIndex("by_user_id", (q) => q.eq("userId", rel.patientId)).first();
      const key = sourceLabel(rel, profile, routeOfPatient.get(rel.patientId));
      const s = bySource.get(key) ?? { patients: 0, attendedVisits: 0 };
      s.patients++;
      s.attendedVisits += attendedByPatient.get(rel.patientId) ?? 0;
      bySource.set(key, s);
    }

    const unpriced = attended.filter((a) => values.get(a._id)?.source === "none").length;
    return {
      truncated,
      totals: {
        booked: visits.length,
        attended: attended.length,
        noShows: visits.filter((a) => a.status === "no_show").length,
        cancelled: visits.filter((a) => a.status === "cancelled_by_patient" || a.status === "cancelled_by_therapist").length,
        newPatients: firstRelByPatient.size,
        valueNaira: toNaira(attended.reduce((s, a) => s + (values.get(a._id)?.kobo ?? 0), 0)),
        unpricedVisits: unpriced,
      },
      clinicians: clinicians.sort((a, b) => b.attended - a.attended),
      services: [...byService.entries()]
        .map(([name, s]) => ({ name, attended: s.attended, valueNaira: toNaira(s.valueKobo) }))
        .sort((a, b) => b.attended - a.attended),
      sources: [...bySource.entries()].map(([name, s]) => ({ name, patients: s.patients, attendedVisits: s.attendedVisits })).sort((a, b) => b.patients - a.patients),
    };
  },
});
