import { mustPayToConfirm } from "./rehabifyFollowUps";
import { startVisitPaymentCheckIn } from "./helpers/visitCheckIns";
import { insertNotification } from "./helpers/pushNotify";
import { query, mutation } from "./helpers/spaceServer";
import { ConvexError, v } from "convex/values";
import { getAuthenticatedUser, ensureUserRole } from "./auth";
import { currentUser, findRelationship } from "./helpers/careAccess";
import { assertNoteTextLength, keepRevision } from "./helpers/noteRevisions";
import { isLiveNote } from "./helpers/liveNotes";

/** Files one calendar note can carry (the workspace allows 10). */
const MAX_SESSION_ATTACHMENTS = 20;

/** The text, voice-note link and files a calendar note stores, within the limits every note has. */
function checkSessionLogContent(args: {
  subjectiveAssessment?: string;
  objectiveAssessment?: string;
  treatmentAdministered?: string;
  planForNextSession?: string;
  voiceNoteUrl?: string;
  attachments?: unknown[];
}) {
  assertNoteTextLength({
    subjectiveAssessment: args.subjectiveAssessment,
    objectiveAssessment: args.objectiveAssessment,
    treatmentAdministered: args.treatmentAdministered,
    planForNextSession: args.planForNextSession,
    voiceNoteUrl: args.voiceNoteUrl,
  });
  if ((args.attachments?.length ?? 0) > MAX_SESSION_ATTACHMENTS) {
    throw new ConvexError(`A note can have up to ${MAX_SESSION_ATTACHMENTS} attachments.`);
  }
}

/**
 * The signed-in physio's notes for one visit, newest first (null when there are none), so the
 * calendar opens them for editing instead of a blank form. A visit can carry more than one note
 * (workspace notes attach to today's visit), so this never assumes there is only one.
 */
export const getMySessionLogForAppointment = query({
  args: { appointmentId: v.id("appointments") },
  handler: async (ctx, args) => {
    const user = await currentUser(ctx);
    if (!user || user.role !== "physiotherapist") return null;
    const logs = await ctx.db
      .query("sessionLogs")
      .withIndex("by_appointment_id", (q) => q.eq("appointmentId", args.appointmentId))
      .collect();
    const mine = logs.filter((log) => log.physiotherapistId === user._id && isLiveNote(log)).sort((a, b) => b.sessionDate - a.sessionDate);
    const log = mine[0];
    if (!log) return null;
    return {
      _id: log._id,
      subjectiveAssessment: log.subjectiveAssessment,
      objectiveAssessment: log.objectiveAssessment,
      treatmentAdministered: log.treatmentAdministered,
      planForNextSession: log.planForNextSession,
      voiceNoteUrl: log.voiceNoteUrl,
      attachments: log.attachments,
      sessionDate: log.sessionDate,
    };
  },
});

/**
 * Get the current user's session logs
 */
export const getMySessionLogs = query({
  args: {
    limit: v.optional(v.number()),
  },
  returns: v.array(v.object({
    _id: v.id("sessionLogs"),
    appointmentId: v.id("appointments"),
    patientId: v.id("users"),
    physiotherapistId: v.id("users"),
    clinicId: v.optional(v.id("clinics")),
    sessionDate: v.number(),
    subjectiveAssessment: v.optional(v.string()),
    objectiveAssessment: v.optional(v.string()),
    treatmentAdministered: v.optional(v.string()),
    planForNextSession: v.optional(v.string()),
    voiceNoteUrl: v.optional(v.string()),
    attachments: v.optional(v.array(v.id("_storage"))),
    patient: v.any(),
    appointment: v.any(),
  })),
  handler: async (ctx, args) => {
    // Get current authenticated user
    const user = await getAuthenticatedUser(ctx);

    // Ensure user is a physiotherapist
    if (user.role !== "physiotherapist") {
      throw new Error("Access denied. Only physiotherapists can view session logs.");
    }

    const limit = args.limit ?? 50;

    // Get session logs for this physiotherapist
    const sessionLogs = await ctx.db
      .query("sessionLogs")
      .filter((q) => q.and(q.eq(q.field("physiotherapistId"), user._id), q.eq(q.field("deletedAt"), undefined)))
      .order("desc")
      .take(limit);

    // Get patient details for each session log
    const sessionLogsWithPatients = await Promise.all(
      sessionLogs.map(async (session) => {
        const patient = await ctx.db.get(session.patientId);
        const appointment = await ctx.db.get(session.appointmentId);
        
        return {
          ...session,
          patient: patient ? {
            _id: patient._id,
            firstName: patient.firstName,
            lastName: patient.lastName,
            email: patient.email,
            imageUrl: patient.imageUrl,
          } : null,
          appointment: appointment ? {
            _id: appointment._id,
            serviceType: appointment.serviceType,
            startTime: appointment.startTime,
            endTime: appointment.endTime,
          } : null,
        };
      })
    );

    return sessionLogsWithPatients;
  },
});

/**
 * Create a new session log entry
 */
export const createSessionLog = mutation({
  args: {
    appointmentId: v.id("appointments"),
    subjectiveAssessment: v.optional(v.string()),
    objectiveAssessment: v.optional(v.string()),
    treatmentAdministered: v.optional(v.string()),
    planForNextSession: v.optional(v.string()),
    voiceNoteUrl: v.optional(v.string()),
    attachments: v.optional(v.array(v.id("_storage"))),
  },
  returns: v.object({
    success: v.boolean(),
    sessionLogId: v.id("sessionLogs"),
    message: v.string(),
  }),
  handler: async (ctx, args) => {
    // Get current user and ensure they're a physiotherapist
    const user = await ensureUserRole(ctx, ["physiotherapist"]);

    // Get the appointment to validate access and get patient info
    const appointment = await ctx.db.get(args.appointmentId);
    if (!appointment) {
      throw new ConvexError("This appointment no longer exists.");
    }

    // Verify physiotherapist owns this appointment
    if (appointment.physiotherapistId !== user._id) {
      throw new ConvexError("This appointment isn't assigned to you.");
    }
    // Writing the note closes the visit, so an unpaid Rehabify visit has to be paid through Rehabify first
    if (appointment.status !== "completed" && (await mustPayToConfirm(ctx, appointment))) {
      throw new ConvexError("This Rehabify patient hasn't paid for this visit yet, so it can't be closed. They pay through Rehabify first.");
    }

    // One calendar note per visit. Workspace notes can also attach to a visit, so there may be
    // several; first() rather than unique(), which would throw on the second.
    const existingSessionLog = await ctx.db
      .query("sessionLogs")
      .withIndex("by_appointment_id", (q) => q.eq("appointmentId", args.appointmentId))
      .filter((q) => q.and(q.eq(q.field("physiotherapistId"), user._id), q.eq(q.field("deletedAt"), undefined)))
      .first();

    if (existingSessionLog) {
      throw new ConvexError("This visit already has notes. Close this window and open the visit again to edit them.");
    }
    checkSessionLogContent(args);

    // Create the session log
    const sessionLogId = await ctx.db.insert("sessionLogs", {
      appointmentId: args.appointmentId,
      patientId: appointment.patientId,
      physiotherapistId: user._id,
      clinicId: appointment.clinicId,
      sessionDate: Date.now(),
      subjectiveAssessment: args.subjectiveAssessment,
      objectiveAssessment: args.objectiveAssessment,
      treatmentAdministered: args.treatmentAdministered,
      planForNextSession: args.planForNextSession,
      voiceNoteUrl: args.voiceNoteUrl,
      attachments: args.attachments,
    });

    // Update appointment status to completed
    await ctx.db.patch(args.appointmentId, {
      status: "completed",
    });
    // A Rehabify patient is asked privately whether they paid the provider directly
    if (appointment.status !== "completed") await startVisitPaymentCheckIn(ctx, appointment);

    // Create notification for patient
    const patient = await ctx.db.get(appointment.patientId);
    const patientName = patient ? `${patient.firstName} ${patient.lastName}` : "Patient";
    
    await insertNotification(ctx, {
      userId: appointment.patientId,
      type: "session_completed",
      priority: "medium",
      status: "pending",
      // Notes reach the patient only when the physio shares them (visitNotesShared.ts)
      payload: {
        title: "Visit recorded",
        body: "Your physio has recorded today's visit.",
        data: {
          entityId: sessionLogId.toString(),
          entityType: "sessionLog",
          actionUrl: "/dashboard/patient/appointments",
        },
      },
      createdAt: Date.now(),
    });

    return {
      success: true,
      sessionLogId,
      message: "Session log created successfully.",
    };
  },
});

/**
 * Update an existing session log
 */
export const updateSessionLog = mutation({
  args: {
    sessionLogId: v.id("sessionLogs"),
    subjectiveAssessment: v.optional(v.string()),
    objectiveAssessment: v.optional(v.string()),
    treatmentAdministered: v.optional(v.string()),
    planForNextSession: v.optional(v.string()),
    voiceNoteUrl: v.optional(v.string()),
    attachments: v.optional(v.array(v.id("_storage"))),
  },
  returns: v.object({
    success: v.boolean(),
    message: v.string(),
  }),
  handler: async (ctx, args) => {
    const user = await ensureUserRole(ctx, ["physiotherapist"]);

    // Get the session log
    const sessionLog = await ctx.db.get(args.sessionLogId);
    if (!sessionLog || !isLiveNote(sessionLog)) {
      throw new ConvexError("These notes no longer exist. Close this window and open the visit again.");
    }

    // Verify physiotherapist owns this session log
    if (sessionLog.physiotherapistId !== user._id) {
      throw new ConvexError("Only the physiotherapist who wrote these notes can change them.");
    }

    checkSessionLogContent(args);

    // Update the session log. When the wording changes, the earlier wording is kept in its history.
    const text = {
      subjectiveAssessment: args.subjectiveAssessment,
      objectiveAssessment: args.objectiveAssessment,
      treatmentAdministered: args.treatmentAdministered,
      planForNextSession: args.planForNextSession,
    };
    const wordingChanged = (Object.keys(text) as (keyof typeof text)[]).some(
      (key) => (text[key]?.trim() || undefined) !== (sessionLog[key]?.trim() || undefined)
    );
    const kept = wordingChanged ? await keepRevision(ctx, sessionLog, user._id, Date.now()) : {};
    await ctx.db.patch(args.sessionLogId, {
      ...text,
      voiceNoteUrl: args.voiceNoteUrl,
      attachments: args.attachments,
      ...kept,
    });

    return {
      success: true,
      message: "Session log updated successfully.",
    };
  },
});

/**
 * Get session logs for a specific patient (for physiotherapist view)
 */
export const getPatientSessionLogs = query({
  args: {
    patientId: v.id("users"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    // Get current user and ensure they're a physiotherapist
    const user = await ensureUserRole(ctx, ["physiotherapist"]);

    // Verify physiotherapist has access to this patient (an active relationship). Older data can
    // link a patient to the same physio twice, so this doesn't use unique(); findRelationship
    // returns the active row first.
    const relationship = await findRelationship(ctx, user._id, args.patientId);

    if (!relationship || relationship.status !== "active") {
      throw new Error("Access denied. Patient not assigned to you.");
    }

    const limit = args.limit ?? 50;

    // Get session logs for this patient by this physiotherapist
    const sessionLogs = await ctx.db
      .query("sessionLogs")
      .withIndex("by_patient_id_and_date", (q) => q.eq("patientId", args.patientId))
      .filter((q) => q.and(q.eq(q.field("physiotherapistId"), user._id), q.eq(q.field("deletedAt"), undefined)))
      .order("desc")
      .take(limit);

    // Get appointment details for each session log
    const sessionLogsWithAppointments = await Promise.all(
      sessionLogs.map(async (session) => {
        const appointment = await ctx.db.get(session.appointmentId);
        
        return {
          ...session,
          appointment: appointment ? {
            _id: appointment._id,
            serviceType: appointment.serviceType,
            startTime: appointment.startTime,
            endTime: appointment.endTime,
            status: appointment.status,
          } : null,
        };
      })
    );

    return sessionLogsWithAppointments;
  },
});

/**
 * Get session statistics for dashboard
 */
export const getSessionStats = query({
  args: {},
  handler: async (ctx) => {
    // Get current user and ensure they're a physiotherapist
    const user = await ensureUserRole(ctx, ["physiotherapist"]);

    // Get all session logs for this physiotherapist
    const allSessions = await ctx.db
      .query("sessionLogs")
      .filter((q) => q.and(q.eq(q.field("physiotherapistId"), user._id), q.eq(q.field("deletedAt"), undefined)))
      .collect();

    // Calculate date boundaries
    const now = Date.now();
    const oneWeekAgo = now - (7 * 24 * 60 * 60 * 1000);
    const oneMonthAgo = now - (30 * 24 * 60 * 60 * 1000);

    // Filter sessions by time periods
    const sessionsThisWeek = allSessions.filter(session => session.sessionDate >= oneWeekAgo);
    const sessionsThisMonth = allSessions.filter(session => session.sessionDate >= oneMonthAgo);

    // Calculate average session duration (mock for now - would need duration field)
    const averageSessionDuration = 45; // minutes - placeholder

    return {
      totalSessions: allSessions.length,
      sessionsThisWeek: sessionsThisWeek.length,
      sessionsThisMonth: sessionsThisMonth.length,
      averageSessionDuration,
    };
  },
});

/**
 * Get a specific session log by ID
 */
export const getSessionLogById = query({
  args: {
    sessionLogId: v.id("sessionLogs"),
  },
  handler: async (ctx, args) => {
    const user = await getAuthenticatedUser(ctx);

    // Get the session log
    const sessionLog = await ctx.db.get(args.sessionLogId);
    if (!sessionLog || !isLiveNote(sessionLog)) {
      throw new Error("Session log not found");
    }

    // Check access permissions
    if (user.role === "physiotherapist") {
      // Physiotherapist can only see their own session logs
      if (sessionLog.physiotherapistId !== user._id) {
        throw new Error("Access denied. Session log not created by you.");
      }
    } else if (user.role === "patient") {
      // Patient can only see their own session logs
      if (sessionLog.patientId !== user._id) {
        throw new Error("Access denied. Session log not for you.");
      }
    } else {
      throw new Error("Access denied. Invalid user role.");
    }

    // Get related data
    const patient = await ctx.db.get(sessionLog.patientId);
    const physiotherapist = await ctx.db.get(sessionLog.physiotherapistId);
    const appointment = await ctx.db.get(sessionLog.appointmentId);
    // Patients see the visit summary, not the clinician's working diagnosis, measures or edit history
    const visitSummary = { ...sessionLog };
    delete visitSummary.diagnosis;
    delete visitSummary.goals;
    delete visitSummary.measures;
    delete visitSummary.revisions;
    delete visitSummary.revisionCount;

    return {
      ...(user.role === "patient" ? visitSummary : sessionLog),
      patient: patient ? {
        _id: patient._id,
        firstName: patient.firstName,
        lastName: patient.lastName,
        email: patient.email,
        imageUrl: patient.imageUrl,
      } : null,
      physiotherapist: physiotherapist ? {
        _id: physiotherapist._id,
        firstName: physiotherapist.firstName,
        lastName: physiotherapist.lastName,
        email: physiotherapist.email,
      } : null,
      appointment: appointment ? {
        _id: appointment._id,
        serviceType: appointment.serviceType,
        startTime: appointment.startTime,
        endTime: appointment.endTime,
        status: appointment.status,
      } : null,
    };
  },
});

/**
 * Get recent session logs for dashboard display
 */
export const getRecentSessions = query({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    // Get current authenticated user
    const user = await getAuthenticatedUser(ctx);

    // Ensure user is a physiotherapist
    if (user.role !== "physiotherapist") {
      throw new Error("Access denied. Only physiotherapists can view recent sessions.");
    }

    const limit = args.limit ?? 10; // Default to 10 recent sessions

    // Get recent session logs for this physiotherapist
    const recentSessions = await ctx.db
      .query("sessionLogs")
      .filter((q) => q.and(q.eq(q.field("physiotherapistId"), user._id), q.eq(q.field("deletedAt"), undefined)))
      .order("desc")
      .take(limit);

    // Get patient and appointment details for each session
    const sessionsWithDetails = await Promise.all(
      recentSessions.map(async (session) => {
        const patient = await ctx.db.get(session.patientId);
        const appointment = await ctx.db.get(session.appointmentId);
        
        return {
          _id: session._id,
          sessionDate: session.sessionDate,
          patientId: session.patientId,
          appointmentId: session.appointmentId,
          subjectiveAssessment: session.subjectiveAssessment,
          treatmentAdministered: session.treatmentAdministered,
          planForNextSession: session.planForNextSession,
          patient: patient ? {
            _id: patient._id,
            firstName: patient.firstName,
            lastName: patient.lastName,
            email: patient.email,
            imageUrl: patient.imageUrl,
          } : null,
          appointment: appointment ? {
            _id: appointment._id,
            serviceType: appointment.serviceType,
            startTime: appointment.startTime,
            endTime: appointment.endTime,
            status: appointment.status,
          } : null,
        };
      })
    );

    return sessionsWithDetails;
  },
});

/**
 * Delete a session log: the same soft delete as physioCare.deleteClinicalNote (kept for the
 * clinical record, hidden everywhere). The visit stays as it was: it happened, note or not.
 */
export const deleteSessionLog = mutation({
  args: {
    sessionLogId: v.id("sessionLogs"),
  },
  handler: async (ctx, args) => {
    const user = await ensureUserRole(ctx, ["physiotherapist"]);

    // Get the session log
    const sessionLog = await ctx.db.get(args.sessionLogId);
    if (!sessionLog) {
      throw new Error("Session log not found");
    }

    // Verify physiotherapist owns this session log
    if (sessionLog.physiotherapistId !== user._id) {
      throw new Error("Access denied. Session log not created by you.");
    }
    if (sessionLog.noteType === "discharge_summary" || sessionLog.noteType === "follow_up_outreach") {
      throw new ConvexError("Discharge summaries and follow-up calls can't be deleted. Edit them instead.");
    }

    if (isLiveNote(sessionLog)) {
      await ctx.db.patch(args.sessionLogId, { deletedAt: Date.now(), deletedBy: user._id });
    }

    return {
      success: true,
      message: "Session log deleted successfully.",
    };
  },
}); 