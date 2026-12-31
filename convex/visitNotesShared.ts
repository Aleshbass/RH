/**
 * Visit notes the patient can read (owner, 4 Dec 2026: patients never saw their notes).
 * The note's author shares it from the patient's record; the patient then sees the assessment,
 * goals, treatment and plan (not the clinical shorthand of the subjective and objective parts),
 * with an optional plain-language message, under Records › From your physio. Their full record,
 * every note included, is in their data export (patients.patientDataExport).
 */
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./helpers/spaceServer";
import { currentUser } from "./helpers/careAccess";
import { isLiveNote } from "./helpers/liveNotes";
import { insertNotification } from "./helpers/pushNotify";

const NOTE_TYPE: Record<string, string> = {
  initial_assessment: "First assessment",
  treatment_note: "Treatment visit",
  follow_up: "Follow-up",
  discharge_summary: "Discharge summary",
  follow_up_outreach: "Follow-up call",
};

export const setNoteShared = mutation({
  args: { noteId: v.id("sessionLogs"), shared: v.boolean(), message: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await currentUser(ctx);
    const note = await ctx.db.get(args.noteId);
    if (!user || !note || !isLiveNote(note)) throw new ConvexError("Note not found.");
    if (note.physiotherapistId !== user._id) throw new ConvexError("Only the clinician who wrote a note can share it.");
    const message = args.message?.trim().slice(0, 1000) || undefined;
    if (!args.shared) {
      await ctx.db.patch(note._id, { sharedWithPatientAt: undefined, patientMessage: undefined });
      return { shared: false };
    }
    const first = !note.sharedWithPatientAt;
    await ctx.db.patch(note._id, { sharedWithPatientAt: note.sharedWithPatientAt ?? Date.now(), patientMessage: message });
    if (first) {
      await insertNotification(ctx, {
        userId: note.patientId,
        type: "session_completed",
        priority: "medium",
        status: "pending",
        payload: {
          title: "Notes from your visit",
          body: `${user.firstName ?? "Your physio"} shared notes from your visit.`,
          link: "/dashboard/patient/records#visit-notes",
          data: { entityId: note._id.toString(), entityType: "sessionLog", actionUrl: "/dashboard/patient/records#visit-notes" },
        },
        createdAt: Date.now(),
      });
    }
    return { shared: true };
  },
});

/** The signed-in patient's shared notes, newest first. */
export const mySharedNotes = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user) return [];
    const notes = await ctx.db
      .query("sessionLogs")
      .withIndex("by_patient_id_and_date", (q) => q.eq("patientId", user._id))
      .order("desc")
      .take(300);
    const names = new Map<string, string>();
    const rows = [];
    for (const n of notes) {
      if (!n.sharedWithPatientAt || !isLiveNote(n)) continue;
      if (!names.has(n.physiotherapistId)) {
        const p = await ctx.db.get(n.physiotherapistId);
        names.set(n.physiotherapistId, p ? `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim() || "Your physio" : "Your physio");
      }
      rows.push({
        _id: n._id,
        sessionDate: n.sessionDate,
        kind: NOTE_TYPE[n.noteType ?? "treatment_note"] ?? "Visit",
        clinician: names.get(n.physiotherapistId)!,
        assessment: n.diagnosis ?? null,
        goals: n.goals ?? null,
        treatment: n.treatmentAdministered ?? null,
        plan: n.planForNextSession ?? null,
        discharge: n.noteType === "discharge_summary",
        message: n.patientMessage ?? null,
      });
      if (rows.length >= 60) break;
    }
    return rows;
  },
});
