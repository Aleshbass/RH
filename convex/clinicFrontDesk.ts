/**
 * Front desk check-in (owner, 4 Dec 2026): the front desk marks a patient as arrived for today's
 * visit, and their clinician gets a push ("Ada has arrived"). Shown as "Arrived 9:52" on the
 * clinic's Appointments and the clinician's schedule.
 */
import { ConvexError, v } from "convex/values";
import { mutation } from "./helpers/spaceServer";
import { requireClinicWrite } from "./clinicTools";
import { insertNotification } from "./helpers/pushNotify";
import { logClinicActivity } from "./helpers/clinicActivity";

const HOUR = 60 * 60 * 1000;

export const markArrived = mutation({
  args: { appointmentId: v.id("appointments"), arrived: v.boolean() },
  handler: async (ctx, args) => {
    const member = await requireClinicWrite(ctx, "appointments");
    const visit = await ctx.db.get(args.appointmentId);
    if (!visit || visit.clinicId !== member.clinic._id) throw new ConvexError("Visit not found.");
    if (!args.arrived) {
      await ctx.db.patch(visit._id, { arrivedAt: undefined, arrivedMarkedBy: undefined });
      return { success: true };
    }
    if (visit.status !== "scheduled" && visit.status !== "confirmed" && visit.status !== "completed") {
      throw new ConvexError("This visit was cancelled or missed.");
    }
    const now = Date.now();
    if (visit.startTime > now + 4 * HOUR || visit.endTime < now - 12 * HOUR) {
      throw new ConvexError("Check in on the day of the visit.");
    }
    await ctx.db.patch(visit._id, { arrivedAt: now, arrivedMarkedBy: member.user._id });

    // The clinician hears it, unless they checked the patient in themselves
    if (visit.physiotherapistId !== member.user._id) {
      const patient = await ctx.db.get(visit.patientId);
      const name = patient ? `${patient.firstName ?? ""} ${patient.lastName ?? ""}`.trim() || "Your patient" : "Your patient";
      await insertNotification(ctx, {
        userId: visit.physiotherapistId,
        type: "patient_arrived",
        priority: "high",
        status: "pending",
        createdAt: now,
        payload: {
          title: `${name} has arrived`,
          body: `For their ${new Date(visit.startTime).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Africa/Lagos" })} visit.`,
          data: { entityId: String(visit._id), entityType: "appointment" },
          link: "/dashboard/physiotherapist/appointments",
        },
      });
    }
    await logClinicActivity(ctx, {
      clinicId: member.clinic._id,
      actorUserId: member.user._id,
      action: "clinic_patient_arrived",
      entityType: "appointment",
      entityId: visit._id,
      patientId: visit.patientId,
    });
    return { success: true };
  },
});

