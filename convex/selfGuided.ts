/**
 * Self-guided programmes (owner, 8 Dec 2026): a patient with mild, simple pain follows a 6-week
 * programme on their own, without a physio. Content: selfGuidedData.ts. Rules: helpers/selfGuidedRules.ts.
 *
 *  - Off until an admin switches it on in Admin › Self-guided, and each programme is offered only
 *    once a clinical lead has signed off its current version.
 *  - Starting: a safety check (any "yes" refuses and puts them in the care queue) and their pain
 *    now (7 or more refuses). The exercises go into an ordinary exercisePrograms row made by the
 *    patient, so My care plan, the 3D player, logs and reminders work as for any programme.
 *  - Every week a check-in: pain, better/same/worse and how often they did them. Every 2 weeks
 *    the exercises get harder if things are going well. Pain up, not improving, or 7/10 at any
 *    time stops the programme and the care team helps them book a physio.
 *  - Free while it's a pilot.
 */
import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdmin } from "./helpers/partnerAccess";
import { adminPatientPrivacy } from "./helpers/clinicPatientPrivacy";
import { currentUser } from "./helpers/careAccess";
import { getOpsSetting, setOpsSetting, OPS_KEYS } from "./helpers/opsSettings";
import { raiseCareSignal } from "./helpers/careSignals";
import { insertNotification } from "./helpers/pushNotify";
import { archiveProgram, referSelfGuided, SELF_GUIDED_PATH } from "./helpers/selfGuided";
import {
  DAY_MS,
  LAPSE_DAYS,
  RESTART_AFTER_DAYS,
  STOP_PAIN,
  WEEK_MS,
  checkInWindow,
  decideCheckIn,
  painStopReason,
  weekOf,
} from "./helpers/selfGuidedRules";
import {
  GENERAL_CHECKS,
  PAIN_GUIDE,
  SELF_GUIDED_EDUCATION,
  SELF_GUIDED_PROGRAMMES,
  SELF_GUIDED_WEEKS,
  STOP_RULES,
  programmeByKey,
  type SelfGuidedItem,
  type SelfGuidedKey,
  type SelfGuidedProgramme,
} from "./selfGuidedData";
import { LIBRARY } from "./exerciseLibraryContent";

// ─────────────────────────────────────────────────────────────────────────────
// Settings
// ─────────────────────────────────────────────────────────────────────────────

type SignOff = { version: string; byId: Id<"users">; byName: string; at: number };
type Settings = { enabled: boolean; signOffs: Partial<Record<SelfGuidedKey, SignOff>> };

async function loadSettings(ctx: QueryCtx): Promise<Settings> {
  const saved = await getOpsSetting<Partial<Settings>>(ctx, OPS_KEYS.selfGuided, {});
  return { enabled: saved.enabled === true, signOffs: saved.signOffs ?? {} };
}

/** Signed off for the content as it is now (a content change voids an older sign-off). */
const signedOff = (settings: Settings, programme: SelfGuidedProgramme) => settings.signOffs[programme.key]?.version === programme.version;

/** What patients can start right now. */
const offeredProgrammes = (settings: Settings) => (settings.enabled ? SELF_GUIDED_PROGRAMMES.filter((p) => signedOff(settings, p)) : []);

/**
 * What this person can start. Demo accounts (Admin › Demo, users.isDemo) also see the drafts, even
 * while the switch is off, so the patient side can be shown in sales demos and training films.
 * Real patients only ever get offeredProgrammes.
 */
const offeredFor = (settings: Settings, user: { isDemo?: boolean } | null) =>
  user?.isDemo ? SELF_GUIDED_PROGRAMMES : offeredProgrammes(settings);

// ─────────────────────────────────────────────────────────────────────────────
// Content helpers
// ─────────────────────────────────────────────────────────────────────────────

const libraryEntry = (slug: string) => LIBRARY.find((entry) => entry.slug === slug) ?? null;
const exerciseName = (slug: string) => libraryEntry(slug)?.name ?? slug.replace(/-/g, " ");

function doseText(item: SelfGuidedItem) {
  const reps = item.holdSeconds ? `${item.reps} × ${item.holdSeconds}s hold` : `${item.reps} reps`;
  return `${item.sets > 1 ? `${item.sets} sets of ` : ""}${reps}, ${item.frequency.toLowerCase()}`;
}

/** A programme as the patient (and the admin reviewing it) sees it. */
function programmeView(programme: SelfGuidedProgramme) {
  return {
    key: programme.key,
    title: programme.title,
    summary: programme.summary,
    forWho: programme.forWho,
    weeks: SELF_GUIDED_WEEKS,
    extraChecks: programme.extraChecks,
    phases: programme.phases.map((phase, i) => ({
      number: i + 1,
      weeks: phase.weeks,
      title: phase.title,
      aim: phase.aim,
      tips: phase.tips,
      exercises: phase.items.map((item) => ({ slug: item.slug, name: exerciseName(item.slug), dose: doseText(item), note: item.note ?? null })),
    })),
  };
}

const newItemKey = () => crypto.randomUUID().replace(/-/g, "").slice(0, 16);

/** The library exercise for a slug: the shared one (not a clinic's own copy). */
async function libraryExercise(ctx: QueryCtx, slug: string) {
  const rows = await ctx.db
    .query("exercises")
    .withIndex("by_animation_slug", (q) => q.eq("animationSlug", slug))
    .take(5);
  return rows.find((row) => row.isPublic) ?? rows[0] ?? null;
}

/** A phase's exercises and tips, as programme items. */
async function phaseItems(ctx: QueryCtx, programme: SelfGuidedProgramme, phase: number): Promise<Doc<"exercisePrograms">["items"]> {
  const stage = programme.phases[phase - 1];
  const items: Doc<"exercisePrograms">["items"] = [];
  for (const item of stage.items) {
    const exercise = await libraryExercise(ctx, item.slug);
    const entry = libraryEntry(item.slug);
    // No library row yet: the exercise still shows, by name with its steps
    const steps = !exercise && entry ? entry.instructions.join(" ") : undefined;
    const note = [item.note, steps].filter(Boolean).join(" ");
    items.push({
      ...(exercise ? { exerciseId: exercise._id } : { name: exerciseName(item.slug) }),
      kind: "exercise",
      sets: item.sets,
      reps: item.reps,
      ...(item.holdSeconds ? { holdSeconds: item.holdSeconds } : {}),
      frequency: item.frequency,
      ...(note ? { note } : {}),
      key: newItemKey(),
    });
  }
  for (const tip of stage.tips) items.push({ kind: "education", name: `Tip for weeks ${stage.weeks[0]} to ${stage.weeks[1]}`, note: tip, key: newItemKey() });
  return items;
}

const programmeNote = (programme: SelfGuidedProgramme, phase: number) => {
  const stage = programme.phases[phase - 1];
  return `Self-guided, weeks ${stage.weeks[0]} to ${stage.weeks[1]}: ${stage.title}. ${stage.aim} Check in every week on the Self-guided page. Stop and tell us if your pain reaches 7 out of 10.`;
};

const daysSince = (from: number, now: number) => Math.floor((now - from) / DAY_MS);

async function patientOrThrow(ctx: QueryCtx) {
  const user = await currentUser(ctx);
  if (!user) throw new ConvexError("Please sign in to continue.");
  if (user.role !== "patient") throw new ConvexError("Self-guided programmes are for patients.");
  return user;
}

async function latestEnrolment(ctx: QueryCtx, patientId: Id<"users">) {
  return await ctx.db
    .query("selfGuidedEnrolments")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .order("desc")
    .first();
}

async function weeklyCheckIns(ctx: QueryCtx, enrolmentId: Id<"selfGuidedEnrolments">) {
  const rows = await ctx.db
    .query("selfGuidedCheckIns")
    .withIndex("by_enrolment", (q) => q.eq("enrolmentId", enrolmentId))
    .order("asc")
    .take(50);
  return rows.filter((row) => row.kind === "weekly");
}

// ─────────────────────────────────────────────────────────────────────────────
// Patient
// ─────────────────────────────────────────────────────────────────────────────

/** For the patient menu: show "Self-guided" when something is offered or they've used it. */
export const available = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user || user.role !== "patient") return { on: false };
    if (offeredFor(await loadSettings(ctx), user).length > 0) return { on: true };
    return { on: (await latestEnrolment(ctx, user._id)) !== null };
  },
});

export const myProgramme = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user || user.role !== "patient") return null;
    const now = Date.now();
    const settings = await loadSettings(ctx);
    const offered = offeredFor(settings, user).map(programmeView);
    // A demo account looking at drafts nobody has signed off: the page says so
    const signedKeys = new Set(offeredProgrammes(settings).map((p) => p.key));
    const demoPreview = user.isDemo === true && offered.some((p) => !signedKeys.has(p.key));
    const enrolment = await latestEnrolment(ctx, user._id);

    let current = null;
    if (enrolment) {
      const programme = programmeByKey(enrolment.programmeKey);
      const checkIns = await ctx.db
        .query("selfGuidedCheckIns")
        .withIndex("by_enrolment", (q) => q.eq("enrolmentId", enrolment._id))
        .order("desc")
        .take(12);
      const daysIn = daysSince(enrolment.startedAt, now);
      const window = checkInWindow(enrolment.lastCheckInAt ?? enrolment.startedAt, now);
      const view = programme ? programmeView(programme) : null;
      current = {
        enrolmentId: enrolment._id,
        key: enrolment.programmeKey,
        title: programme?.title ?? "Self-guided programme",
        status: enrolment.status,
        phase: enrolment.phase,
        phaseCount: programme?.phases.length ?? 3,
        week: Math.min(weekOf(daysIn), SELF_GUIDED_WEEKS),
        weeks: SELF_GUIDED_WEEKS,
        startedAt: enrolment.startedAt,
        baselinePain: enrolment.baselinePain,
        latestPain: enrolment.latestPain ?? null,
        stage: view?.phases[enrolment.phase - 1] ?? null,
        nextStage: view?.phases[enrolment.phase] ?? null,
        checkIn: enrolment.status === "active" ? window : null,
        endedAt: enrolment.endedAt ?? null,
        endReason: enrolment.endReason ?? null,
        // After a stop for pain, a new programme waits a while (or for a physio)
        restartFrom: enrolment.status === "referred" && enrolment.endedAt ? enrolment.endedAt + RESTART_AFTER_DAYS * DAY_MS : null,
        history: checkIns.map((c) => ({
          id: c._id,
          kind: c.kind,
          week: c.week,
          pain: c.pain,
          change: c.change ?? null,
          adherence: c.adherence ?? null,
          outcome: c.outcome,
          reason: c.reason ?? null,
          at: c.createdAt,
        })),
      };
    }

    return {
      offered,
      demoPreview,
      generalChecks: GENERAL_CHECKS,
      painGuide: PAIN_GUIDE,
      stopRules: STOP_RULES,
      education: SELF_GUIDED_EDUCATION,
      stopPain: STOP_PAIN,
      current,
    };
  },
});

export const start = mutation({
  args: {
    key: v.string(),
    // Safety questions answered "yes"
    flags: v.array(v.string()),
    pain: v.number(),
    agreed: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await patientOrThrow(ctx);
    const now = Date.now();
    const settings = await loadSettings(ctx);
    const programme = programmeByKey(args.key);
    if (!programme || !offeredFor(settings, user).some((p) => p.key === programme.key)) {
      throw new ConvexError("This programme isn't available yet.");
    }
    const pain = Math.round(args.pain);
    if (!Number.isFinite(pain) || pain < 0 || pain > 10) throw new ConvexError("Choose your pain from 0 to 10.");

    const latest = await latestEnrolment(ctx, user._id);
    if (latest?.status === "active") throw new ConvexError("You're already on a self-guided programme. Stop it first to start another.");
    if (latest?.status === "referred" && latest.endedAt && now < latest.endedAt + RESTART_AFTER_DAYS * DAY_MS) {
      throw new ConvexError("Your last programme said a physio should see you first. Please book a physio, or try again in two weeks.");
    }

    const known = new Map([...GENERAL_CHECKS, ...programme.extraChecks].map((c) => [c.id, c]));
    const flags = [...new Set(args.flags)].filter((id) => known.has(id));
    if (flags.length > 0 || pain >= STOP_PAIN) {
      const urgent = flags.some((id) => GENERAL_CHECKS.find((c) => c.id === id)?.urgent);
      const reason = flags.length
        ? `Safety check: ${flags.map((id) => known.get(id)!.text.toLowerCase()).join("; ")}`
        : `Pain ${pain}/10 at the start`;
      await ctx.db.insert("selfGuidedCheckIns", {
        patientId: user._id,
        programmeKey: programme.key,
        kind: "refused_start",
        week: 0,
        pain,
        flags,
        outcome: "refused",
        reason,
        createdAt: now,
      });
      if (!user.isDemo) {
        await raiseCareSignal(ctx, {
          kind: "self_guided",
          patientId: user._id,
          detail: `Couldn't start the ${programme.title.toLowerCase()} programme. ${urgent ? "URGENT. " : ""}${reason}`,
        });
      }
      return { started: false as const, urgent, reason };
    }

    // Asked last on the page, so a refusal above doesn't need it
    if (!args.agreed) throw new ConvexError("Please confirm you've read how the programme works.");
    const items = await phaseItems(ctx, programme, 1);
    const programId = await ctx.db.insert("exercisePrograms", {
      patientId: user._id,
      // Made by the patient: how the rest of the app tells it's self-guided (helpers/selfGuided.ts)
      createdBy: user._id,
      title: `Self-guided: ${programme.title}`,
      note: programmeNote(programme, 1),
      items,
      status: "active",
      createdAt: now,
      updatedAt: now,
    });
    const allChecks = [...GENERAL_CHECKS, ...programme.extraChecks].map((c) => c.id);
    await ctx.db.insert("selfGuidedEnrolments", {
      patientId: user._id,
      programmeKey: programme.key,
      version: programme.version,
      programId,
      phase: 1,
      status: "active",
      baselinePain: pain,
      latestPain: pain,
      checksCleared: allChecks,
      startedAt: now,
      phaseStartedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    return { started: true as const, programId };
  },
});

async function activeEnrolmentOrThrow(ctx: MutationCtx, patientId: Id<"users">) {
  const enrolment = await latestEnrolment(ctx, patientId);
  if (!enrolment || enrolment.status !== "active") throw new ConvexError("You're not on a self-guided programme right now.");
  const programme = programmeByKey(enrolment.programmeKey);
  if (!programme) throw new ConvexError("This programme is no longer available.");
  return { enrolment, programme };
}

const cleanNote = (note?: string) => (note ? note.replace(/\s+/g, " ").trim().slice(0, 500) || undefined : undefined);

export const checkIn = mutation({
  args: {
    pain: v.number(),
    change: v.union(v.literal("better"), v.literal("same"), v.literal("worse")),
    adherence: v.union(v.literal("most"), v.literal("some"), v.literal("few")),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await patientOrThrow(ctx);
    const { enrolment, programme } = await activeEnrolmentOrThrow(ctx, user._id);
    const now = Date.now();
    const pain = Math.round(args.pain);
    if (!Number.isFinite(pain) || pain < 0 || pain > 10) throw new ConvexError("Choose your pain from 0 to 10.");
    const window = checkInWindow(enrolment.lastCheckInAt ?? enrolment.startedAt, now);
    if (!window.open) throw new ConvexError("Your next check-in isn't open yet. Use \"My pain is worse\" if something has changed.");

    const previous = await weeklyCheckIns(ctx, enrolment._id);
    const daysIn = daysSince(enrolment.startedAt, now);
    const decision = decideCheckIn(
      {
        daysIn,
        phase: enrolment.phase,
        phaseCount: programme.phases.length,
        weeks: SELF_GUIDED_WEEKS,
        baselinePain: enrolment.baselinePain,
        previous: previous.map((c) => ({ pain: c.pain, change: c.change ?? "same" })),
      },
      { pain, change: args.change, adherence: args.adherence }
    );
    const week = Math.min(weekOf(daysIn), SELF_GUIDED_WEEKS + 1);
    const base = {
      enrolmentId: enrolment._id,
      patientId: user._id,
      programmeKey: programme.key,
      kind: "weekly" as const,
      week,
      pain,
      change: args.change,
      adherence: args.adherence,
      note: cleanNote(args.note),
      createdAt: now,
    };
    await ctx.db.patch(enrolment._id, { lastCheckInAt: now, latestPain: pain, updatedAt: now });

    if (decision.action === "stop") {
      await ctx.db.insert("selfGuidedCheckIns", { ...base, outcome: "referred", reason: decision.reason });
      await referSelfGuided(ctx, { ...enrolment, latestPain: pain }, decision.reason);
      return { outcome: "referred" as const, reason: decision.reason };
    }
    if (decision.action === "complete") {
      await ctx.db.insert("selfGuidedCheckIns", { ...base, outcome: "completed" });
      // Their last exercises stay in My care plan to keep doing a few times a week
      await ctx.db.patch(enrolment._id, { status: "completed", endedAt: now, endReason: "Finished the 6 weeks", updatedAt: now });
      return { outcome: "completed" as const };
    }
    if (decision.movedUp) {
      const items = await phaseItems(ctx, programme, decision.phase);
      const program = await ctx.db.get(enrolment.programId);
      if (program) {
        await ctx.db.patch(program._id, {
          items,
          note: programmeNote(programme, decision.phase),
          status: "active",
          archivedAt: undefined,
          updatedAt: now,
        });
      }
      await ctx.db.patch(enrolment._id, { phase: decision.phase, phaseStartedAt: now });
      await ctx.db.insert("selfGuidedCheckIns", { ...base, outcome: "moved_up" });
      return { outcome: "moved_up" as const, phase: decision.phase, title: programme.phases[decision.phase - 1].title };
    }
    await ctx.db.insert("selfGuidedCheckIns", { ...base, outcome: "continue" });
    return { outcome: "continue" as const, held: decision.held ?? null };
  },
});

/** "My pain is worse", any day: high or rising pain stops the programme; otherwise, ease off. */
export const reportFlare = mutation({
  args: { pain: v.number(), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await patientOrThrow(ctx);
    const { enrolment, programme } = await activeEnrolmentOrThrow(ctx, user._id);
    const now = Date.now();
    const pain = Math.round(args.pain);
    if (!Number.isFinite(pain) || pain < 0 || pain > 10) throw new ConvexError("Choose your pain from 0 to 10.");
    const reason = painStopReason(pain, enrolment.baselinePain);
    await ctx.db.insert("selfGuidedCheckIns", {
      enrolmentId: enrolment._id,
      patientId: user._id,
      programmeKey: programme.key,
      kind: "flare",
      week: weekOf(daysSince(enrolment.startedAt, now)),
      pain,
      note: cleanNote(args.note),
      outcome: reason ? "referred" : "continue",
      ...(reason ? { reason } : {}),
      createdAt: now,
    });
    await ctx.db.patch(enrolment._id, { latestPain: pain, updatedAt: now });
    if (reason) {
      await referSelfGuided(ctx, { ...enrolment, latestPain: pain }, reason);
      return { referred: true as const, reason };
    }
    return { referred: false as const };
  },
});

export const stop = mutation({
  args: { reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await patientOrThrow(ctx);
    const { enrolment } = await activeEnrolmentOrThrow(ctx, user._id);
    const now = Date.now();
    await archiveProgram(ctx, enrolment.programId, now);
    await ctx.db.patch(enrolment._id, {
      status: "stopped",
      endedAt: now,
      endReason: cleanNote(args.reason) ?? "Stopped by the patient",
      updatedAt: now,
    });
    return { ok: true };
  },
});

/**
 * Demo accounts only (CLI, for demos and training films): moves a demo patient's latest programme
 * `days` into the past, so the next weekly check-in opens without waiting a week.
 */
export const demoShiftDaysInternal = internalMutation({
  args: { patientId: v.id("users"), days: v.number() },
  handler: async (ctx, args) => {
    const patient = await ctx.db.get(args.patientId);
    if (!patient?.isDemo) throw new ConvexError("Only for demo accounts.");
    const days = Math.round(args.days);
    if (!Number.isFinite(days) || days < 1 || days > 21) throw new ConvexError("Choose 1 to 21 days.");
    const enrolment = await latestEnrolment(ctx, patient._id);
    if (!enrolment) throw new ConvexError("This demo patient isn't on a programme.");
    const shift = days * DAY_MS;
    await ctx.db.patch(enrolment._id, {
      startedAt: enrolment.startedAt - shift,
      phaseStartedAt: enrolment.phaseStartedAt - shift,
      ...(enrolment.lastCheckInAt ? { lastCheckInAt: enrolment.lastCheckInAt - shift } : {}),
      ...(enrolment.endedAt ? { endedAt: enrolment.endedAt - shift } : {}),
    });
    const checkIns = await ctx.db
      .query("selfGuidedCheckIns")
      .withIndex("by_enrolment", (q) => q.eq("enrolmentId", enrolment._id))
      .take(50);
    for (const row of checkIns) await ctx.db.patch(row._id, { createdAt: row.createdAt - shift });
    return { shiftedDays: days, checkIns: checkIns.length };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Daily: check-in reminders, and pausing programmes nobody checks in on
// ─────────────────────────────────────────────────────────────────────────────

export const sweep = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const active = await ctx.db
      .query("selfGuidedEnrolments")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .take(500);
    let reminded = 0;
    let paused = 0;
    for (const enrolment of active) {
      const last = enrolment.lastCheckInAt ?? enrolment.startedAt;
      if (now - last >= LAPSE_DAYS * DAY_MS) {
        // Three weeks without a check-in: nobody knows how it's going, so pause it
        await archiveProgram(ctx, enrolment.programId, now);
        await ctx.db.patch(enrolment._id, { status: "stopped", endedAt: now, endReason: "No check-in for 3 weeks", updatedAt: now });
        await insertNotification(ctx, {
          userId: enrolment.patientId,
          type: "self_guided_check_in",
          priority: "medium",
          status: "pending",
          payload: {
            title: "We've paused your self-guided programme",
            body: "We haven't heard how it's going for 3 weeks. You can start again any time, or book a physio.",
            link: SELF_GUIDED_PATH,
            data: { actionUrl: SELF_GUIDED_PATH },
          },
          createdAt: now,
        });
        paused++;
        continue;
      }
      if (now - last >= WEEK_MS && enrolment.remindedFor !== last) {
        await insertNotification(ctx, {
          userId: enrolment.patientId,
          type: "self_guided_check_in",
          priority: "medium",
          status: "pending",
          payload: {
            title: "Time for your weekly check-in",
            body: "Two minutes: tell us how your pain is, so your exercises can move on when you're ready.",
            link: SELF_GUIDED_PATH,
            data: { actionUrl: SELF_GUIDED_PATH },
          },
          createdAt: now,
        });
        await ctx.db.patch(enrolment._id, { remindedFor: last });
        reminded++;
      }
    }
    return { reminded, paused };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Admin › Self-guided
// ─────────────────────────────────────────────────────────────────────────────

export const adminOverview = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "selfGuided:adminOverview");
    const settings = await loadSettings(ctx);
    const now = Date.now();

    const programmes = [];
    for (const programme of SELF_GUIDED_PROGRAMMES) {
      const view = programmeView(programme);
      // Which exercises have a library row and an approved 3D animation (patients only see approved ones)
      const phases = [];
      for (const phase of view.phases) {
        const exercises = [];
        for (const exercise of phase.exercises) {
          const row = await libraryExercise(ctx, exercise.slug);
          exercises.push({ ...exercise, inLibrary: row !== null, animationApproved: row?.animationStatus === "approved" });
        }
        phases.push({ ...phase, exercises });
      }
      const signOff = settings.signOffs[programme.key];
      programmes.push({
        ...view,
        phases,
        version: programme.version,
        signOff: signOff ? { byName: signOff.byName, at: signOff.at, version: signOff.version, current: signOff.version === programme.version } : null,
      });
    }

    const statuses = ["active", "completed", "referred", "stopped"] as const;
    const counts: Record<(typeof statuses)[number], number> = { active: 0, completed: 0, referred: 0, stopped: 0 };
    const recent: Doc<"selfGuidedEnrolments">[] = [];
    // Demo accounts (which can start the drafts) are left out of the counts, as from the table
    const demo = new Map<Id<"users">, boolean>();
    const isDemoPatient = async (id: Id<"users">) => {
      if (!demo.has(id)) demo.set(id, (await ctx.db.get(id))?.isDemo === true);
      return demo.get(id)!;
    };
    for (const status of statuses) {
      const all = await ctx.db
        .query("selfGuidedEnrolments")
        .withIndex("by_status", (q) => q.eq("status", status))
        .order("desc")
        .take(300);
      const rows = [];
      for (const row of all) if (!(await isDemoPatient(row.patientId))) rows.push(row);
      counts[status] = rows.length;
      recent.push(...rows.slice(0, 60));
    }
    recent.sort((a, b) => b.createdAt - a.createdAt);

    // A clinic's private patient by their ID only (helpers/clinicPatientPrivacy.ts)
    const privacy = adminPatientPrivacy(ctx);
    const enrolments = [];
    for (const row of recent.slice(0, 100)) {
      const patient = await privacy.get(row.patientId);
      if (patient?.isDemo) continue;
      const programme = programmeByKey(row.programmeKey);
      enrolments.push({
        id: row._id,
        patientId: row.patientId,
        patientName: [patient?.firstName, patient?.lastName].filter(Boolean).join(" ") || "Patient",
        patientNumber: patient?.patientNumber ?? null,
        programme: programme?.title ?? row.programmeKey,
        status: row.status,
        week: Math.min(weekOf(daysSince(row.startedAt, row.endedAt ?? now)), SELF_GUIDED_WEEKS),
        phase: row.phase,
        baselinePain: row.baselinePain,
        latestPain: row.latestPain ?? null,
        startedAt: row.startedAt,
        lastCheckInAt: row.lastCheckInAt ?? null,
        endedAt: row.endedAt ?? null,
        endReason: row.endReason ?? null,
      });
    }

    // Starts the safety check refused (last 30 days)
    const since = now - 30 * DAY_MS;
    const refusedRows = (
      await ctx.db
        .query("selfGuidedCheckIns")
        .order("desc")
        .take(400)
    ).filter((row) => row.kind === "refused_start" && row.createdAt >= since);
    const refused = [];
    for (const row of refusedRows.slice(0, 30)) {
      const patient = await privacy.get(row.patientId);
      if (patient?.isDemo) continue;
      refused.push({
        id: row._id,
        patientId: row.patientId,
        patientName: [patient?.firstName, patient?.lastName].filter(Boolean).join(" ") || "Patient",
        patientNumber: patient?.patientNumber ?? null,
        programme: programmeByKey(row.programmeKey)?.title ?? row.programmeKey,
        reason: row.reason ?? null,
        at: row.createdAt,
      });
    }

    return {
      enabled: settings.enabled,
      generalChecks: GENERAL_CHECKS,
      stopRules: STOP_RULES,
      painGuide: PAIN_GUIDE,
      education: SELF_GUIDED_EDUCATION,
      programmes,
      counts,
      enrolments,
      refused,
    };
  },
});

export const adminSetEnabled = mutation({
  args: { enabled: v.boolean() },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx, "selfGuided:adminSetEnabled");
    const settings = await loadSettings(ctx);
    await setOpsSetting(ctx, OPS_KEYS.selfGuided, { ...settings, enabled: args.enabled }, user._id);
    return { ok: true };
  },
});

/** A clinical lead confirms a programme's content is safe to offer (this version). */
export const adminSignOff = mutation({
  args: { key: v.string(), signed: v.boolean() },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx, "selfGuided:adminSignOff");
    const programme = programmeByKey(args.key);
    if (!programme) throw new ConvexError("Unknown programme.");
    const settings = await loadSettings(ctx);
    const signOffs = { ...settings.signOffs };
    if (args.signed) {
      signOffs[programme.key] = {
        version: programme.version,
        byId: user._id,
        byName: [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email || "An admin",
        at: Date.now(),
      };
    } else {
      delete signOffs[programme.key];
    }
    await setOpsSetting(ctx, OPS_KEYS.selfGuided, { ...settings, signOffs }, user._id);
    return { ok: true };
  },
});
