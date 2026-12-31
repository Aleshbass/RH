/**
 * The practice's public page and online booking (owner, 4 Dec 2026): /c/<slug> shows a clinic,
 * its services and team, and /p/<slug> an independent physio (helpers/practiceScope.ts), and both
 * let anyone ask to book a free time without an account. The request lands in Appointments ›
 * Website requests (the clinic's, or the physio's); the practice adds them as a patient and books
 * it. Clinics are listed at /clinics once their page is on. Payment is the practice's own: nothing
 * is paid on the page.
 */
import { hasOwnPractice } from "./helpers/physioSpace";
import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./helpers/spaceServer";
import type { Doc, Id } from "./_generated/dataModel";
import { enrolClinicPatient, getClinicStaffUserIds } from "./clinicTools";
import { normalizePhone } from "./helpers/partnerShared";
import { insertNotification } from "./helpers/pushNotify";
import { zonedDateKey, zonedDateTimeToUtc, zonedTimeKey } from "./helpers/lagosTime";
import { getPractice, getPracticeOrNull, inPractice, logPracticeActivity, practiceKey, type Practice } from "./helpers/practiceScope";
import { isApproved } from "./helpers/careAccess";
import { computeAvailableSlots, normalizeAvailabilitySchedule, practiceZoneOf } from "./calendar/availability";
import { addPhysioPatient } from "./physioPatients";

const ZONE = "Africa/Lagos";
const DAY = 24 * 60 * 60 * 1000;
const STEP_MINUTES = 30;
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
const BUSY = new Set(["scheduled", "confirmed", "completed"]);
const RESERVED_SLUGS = new Set(["new", "edit", "admin", "api", "clinic", "clinics", "dashboard", "rehabify", "search", "book"]);

type DayHours = { open: string; close: string; active: boolean };

export function slugify(value: string) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

type PublicOwner =
  | { kind: "clinic"; clinic: Doc<"clinics">; zone: string; name: string; ownerId: Id<"users"> }
  | { kind: "solo"; physio: Doc<"users">; profile: Doc<"physiotherapistProfiles"> | null; zone: string; name: string; ownerId: Id<"users"> };

const personName = (u: Pick<Doc<"users">, "firstName" | "lastName">) => `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim();

/** A practice that can be shown in public: page on, clinic not suspended, physio approved and active. */
async function publicPageBySlug(ctx: QueryCtx, slug: string): Promise<{ page: Doc<"clinicPublicPages">; owner: PublicOwner } | null> {
  const page = await ctx.db
    .query("clinicPublicPages")
    .withIndex("by_slug", (q) => q.eq("slug", slug.toLowerCase()))
    .first();
  if (!page || !page.enabled) return null;
  if (page.clinicId) {
    const clinic = await ctx.db.get(page.clinicId);
    if (!clinic || clinic.status === "suspended") return null;
    return { page, owner: { kind: "clinic", clinic, zone: ZONE, name: clinic.name, ownerId: clinic.ownerId } };
  }
  if (!page.physioId) return null;
  const physio = await ctx.db.get(page.physioId);
  // An independent physio still in their own practice (not since moved into a clinic)
  if (!physio || physio.role !== "physiotherapist") return null;
  if (!hasOwnPractice(physio) && (physio.clinicId || (physio.status && physio.status !== "active"))) return null;
  if (!(await isApproved(ctx, physio._id))) return null;
  const profile = physio.physiotherapistProfileId ? await ctx.db.get(physio.physiotherapistProfileId) : null;
  return {
    page,
    owner: { kind: "solo", physio, profile, zone: practiceZoneOf(profile), name: personName(physio) || "Physiotherapist", ownerId: physio._id },
  };
}

/** Clinicians who can be booked: the team without the owner's account, not suspended. */
async function bookableClinicians(ctx: QueryCtx, clinic: Doc<"clinics">) {
  const ids = [...(await getClinicStaffUserIds(ctx, clinic))].filter((id) => id !== clinic.ownerId);
  const users = await Promise.all(ids.map((id) => ctx.db.get(id)));
  return users.filter((u): u is Doc<"users"> => Boolean(u && (!u.status || u.status === "active")));
}

function hoursFor(clinic: Doc<"clinics">, date: string): DayHours | null {
  const hours = (clinic.workingHours ?? {}) as Record<string, DayHours>;
  const [y, m, d] = date.split("-").map(Number);
  const weekday = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const day = hours[weekday];
  return day && day.active && day.open && day.close ? day : null;
}

/** An independent physio's services: their own session rates (Settings › Profile). */
function soloServices(profile: Doc<"physiotherapistProfiles"> | null) {
  if (!profile) return [];
  const rows: [string, number | undefined, number][] = [
    ["Initial assessment", profile.initialConsultRate, 60],
    ["Follow-up", profile.hourlyRate, 60],
    ["Home visit", profile.inPersonConsultationRate, 60],
    ["Online session", profile.virtualConsultationRate, 45],
  ];
  return rows.filter(([, kobo]) => typeof kobo === "number" && kobo > 0).map(([name, kobo, minutes]) => ({ name, priceNaira: Math.round(kobo!) / 100, durationMinutes: minutes }));
}

/**
 * Start times on a day (every 30 minutes) a visit of this length fits, with the practice's
 * notice: a clinic's opening hours with any clinician free, or the physio's own working hours
 * and diary (calendar/availability.ts). Times are wall-clock "HH:MM" in the practice's zone.
 */
async function freeTimesOn(ctx: QueryCtx, owner: PublicOwner, page: Doc<"clinicPublicPages">, date: string, lengthMinutes: number) {
  const earliest = Date.now() + (page.minNoticeHours ?? 2) * 60 * 60 * 1000;
  if (owner.kind === "solo") {
    const dayStart = zonedDateTimeToUtc(date, "00:00", owner.zone);
    const slots = await computeAvailableSlots(ctx, {
      physiotherapistId: owner.physio._id,
      startDate: dayStart,
      endDate: dayStart + DAY - 1,
      sessionDuration: lengthMinutes,
      stepMinutes: STEP_MINUTES,
    });
    return slots
      .filter((s) => s.start >= earliest && zonedDateKey(s.start, owner.zone) === date)
      .map((s) => zonedTimeKey(s.start, owner.zone));
  }
  const clinic = owner.clinic;
  const hours = hoursFor(clinic, date);
  if (!hours) return [];
  const clinicians = await bookableClinicians(ctx, clinic);
  if (clinicians.length === 0) return [];
  const open = zonedDateTimeToUtc(date, hours.open, ZONE);
  const close = zonedDateTimeToUtc(date, hours.close, ZONE);
  const visits = await ctx.db
    .query("appointments")
    .withIndex("by_clinic_id_and_time", (q) => q.eq("clinicId", clinic._id).gte("startTime", open - 4 * 60 * 60 * 1000).lt("startTime", close))
    .collect();
  const busyBy = new Map<string, { start: number; end: number }[]>();
  for (const visit of visits) {
    if (!BUSY.has(visit.status) || visit.isRecordOnly) continue;
    const list = busyBy.get(visit.physiotherapistId) ?? [];
    list.push({ start: visit.startTime, end: visit.endTime });
    busyBy.set(visit.physiotherapistId, list);
  }
  const length = lengthMinutes * 60 * 1000;
  const times: string[] = [];
  for (let start = open; start + length <= close; start += STEP_MINUTES * 60 * 1000) {
    if (start < earliest) continue;
    const someoneFree = clinicians.some((c) => !(busyBy.get(c._id) ?? []).some((b) => b.start < start + length && start < b.end));
    if (someoneFree) times.push(zonedTimeKey(start, ZONE));
  }
  return times;
}

// ─────────────────────────────────────────────────────────────────────────────
// Public (no sign-in)
// ─────────────────────────────────────────────────────────────────────────────

/** Everything the practice's public page shows. Null when the page is off or doesn't exist. */
export const getPublicClinic = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    const found = await publicPageBySlug(ctx, slug);
    if (!found) return null;
    const { page, owner } = found;

    if (owner.kind === "solo") {
      const { physio, profile } = owner;
      const schedule = normalizeAvailabilitySchedule(profile?.availabilitySchedule, owner.zone);
      const byDay = new Map(schedule.weeklyHours.map((d) => [d.dayOfWeek, d]));
      return {
        kind: "solo" as const,
        // For the reviews on the page (marketplace/reviews.ts)
        physioId: physio._id,
        slug: page.slug,
        name: owner.name,
        headline: page.headline ?? null,
        about: profile?.bio ?? null,
        logoUrl: physio.imageUrl ?? null,
        photos: [] as string[],
        address: profile?.location ?? null,
        city: null,
        state: null,
        phone: null,
        email: null,
        website: null,
        specializations: (profile?.specializations ?? []).slice(0, 8),
        facilities: [] as string[],
        languages: profile?.languagesSpoken ?? [],
        yearsOfExperience: profile?.yearsOfExperience ?? null,
        services: soloServices(profile).map((s) => ({ ...s, priceNaira: page.showPrices ? s.priceNaira : null })),
        hours: [1, 2, 3, 4, 5, 6, 0].map((dow) => {
          const day = byDay.get(dow);
          const slots = day?.isAvailable ? day.slots : [];
          return { day: DAYS[dow], open: slots[0]?.start ?? null, close: slots[slots.length - 1]?.end ?? null };
        }),
        team: [] as { name: string; imageUrl: string | null; specializations: string[] }[],
        bookingOn: page.bookingOn,
      };
    }

    const { clinic } = owner;
    const [outside, inside] = await Promise.all([
      clinic.clinicImageOutside ? ctx.storage.getUrl(clinic.clinicImageOutside) : null,
      clinic.clinicImageInside ? ctx.storage.getUrl(clinic.clinicImageInside) : null,
    ]);
    let team: { name: string; imageUrl: string | null; specializations: string[] }[] = [];
    if (page.showTeam) {
      const clinicians = await bookableClinicians(ctx, clinic);
      team = await Promise.all(
        clinicians.slice(0, 24).map(async (user) => {
          const profile = await ctx.db
            .query("physiotherapistProfiles")
            .withIndex("by_user_id", (q) => q.eq("userId", user._id))
            .first();
          return {
            name: personName(user) || "Physiotherapist",
            imageUrl: user.imageUrl ?? null,
            specializations: (profile?.specializations ?? []).slice(0, 4),
          };
        })
      );
    }
    const hours = (clinic.workingHours ?? {}) as Record<string, DayHours>;
    return {
      kind: "clinic" as const,
      slug: page.slug,
      name: clinic.name,
      headline: page.headline ?? null,
      about: clinic.description ?? null,
      logoUrl: clinic.logoUrl ?? null,
      photos: [outside, inside].filter((url): url is string => Boolean(url)),
      address: clinic.address ?? clinic.location ?? null,
      city: clinic.city ?? null,
      state: clinic.state ?? null,
      phone: clinic.contactPhone ?? null,
      email: clinic.contactEmail ?? null,
      website: clinic.website ?? null,
      specializations: clinic.specializations ?? [],
      facilities: clinic.facilities ?? [],
      languages: [] as string[],
      yearsOfExperience: null,
      services: (clinic.priceList ?? []).map((p) => ({
        name: p.name,
        priceNaira: page.showPrices ? p.priceNaira : null,
        durationMinutes: p.durationMinutes ?? null,
      })),
      hours: DAYS.slice(1)
        .concat("sunday")
        .map((day) => ({ day, open: hours[day]?.active ? hours[day].open : null, close: hours[day]?.active ? hours[day].close : null })),
      team,
      bookingOn: page.bookingOn,
    };
  },
});

/** Free start times on a day for the public booking form ("HH:MM" in the practice's zone). */
export const getPublicFreeTimes = query({
  args: { slug: v.string(), date: v.string(), lengthMinutes: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const found = await publicPageBySlug(ctx, args.slug);
    if (!found || !found.page.bookingOn) return [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)) return [];
    const today = zonedDateKey(Date.now(), found.owner.zone);
    const last = zonedDateKey(Date.now() + 60 * DAY, found.owner.zone);
    if (args.date < today || args.date > last) return [];
    const length = Math.min(180, Math.max(15, Math.round(args.lengthMinutes ?? 60)));
    return await freeTimesOn(ctx, found.owner, found.page, args.date, length);
  },
});

/** A visitor asks to book. The practice confirms by phone or WhatsApp and books it. */
export const requestPublicBooking = mutation({
  args: {
    slug: v.string(),
    name: v.string(),
    phone: v.string(),
    email: v.optional(v.string()),
    service: v.optional(v.string()),
    date: v.optional(v.string()),
    time: v.optional(v.string()),
    lengthMinutes: v.optional(v.number()),
    message: v.optional(v.string()),
    // Left empty by people; bots fill every field
    website: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const found = await publicPageBySlug(ctx, args.slug);
    if (!found || !found.page.bookingOn) throw new ConvexError("Online requests aren't open right now. Please get in touch directly.");
    const { owner, page } = found;
    if (args.website?.trim()) return { ok: true };
    const name = args.name.trim().replace(/\s+/g, " ");
    if (name.length < 3 || name.length > 80 || !name.includes(" ")) throw new ConvexError("Enter your first and last name.");
    const phone = normalizePhone(args.phone);
    if (!phone) throw new ConvexError("Enter a phone number we can reach you on, e.g. 0803 123 4567.");
    const email = args.email?.trim().toLowerCase() || undefined;
    if (email && (!/^\S+@\S+\.\S+$/.test(email) || email.length > 120)) throw new ConvexError("That email address doesn't look right.");

    // A time they picked must still be free
    let requestedStart: number | undefined;
    const length = Math.min(180, Math.max(15, Math.round(args.lengthMinutes ?? 60)));
    if (args.date && args.time) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date) || !/^\d{2}:\d{2}$/.test(args.time)) throw new ConvexError("Pick a day and time again.");
      const free = await freeTimesOn(ctx, owner, page, args.date, length);
      if (!free.includes(args.time)) throw new ConvexError("That time was just taken. Please pick another.");
      requestedStart = zonedDateTimeToUtc(args.date, args.time, owner.zone);
    }

    // Not more than three open requests from one number with one practice
    const key = owner.kind === "clinic" ? { clinicId: owner.clinic._id } : { physioId: owner.physio._id };
    const earlier = await ctx.db.query("clinicWebRequests").withIndex("by_phone", (q) => q.eq("phone", phone)).collect();
    if (earlier.filter((r) => inPractice(key, r) && r.status === "open").length >= 3) {
      throw new ConvexError(`You already have requests waiting with ${owner.name}. They'll contact you soon.`);
    }
    if (earlier.filter((r) => r.createdAt > Date.now() - DAY).length >= 6) throw new ConvexError("Too many requests from this number today.");

    const requestId = await ctx.db.insert("clinicWebRequests", {
      ...key,
      name,
      phone,
      email,
      service: args.service?.trim().slice(0, 120) || undefined,
      requestedStart,
      durationMinutes: length,
      message: args.message?.trim().slice(0, 1000) || undefined,
      status: "open",
      createdAt: Date.now(),
    });
    const when = requestedStart
      ? new Date(requestedStart).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: owner.zone })
      : null;
    await insertNotification(ctx, {
      userId: owner.ownerId,
      type: "clinic_booking_request",
      priority: "high",
      status: "pending",
      createdAt: Date.now(),
      payload: {
        title: owner.kind === "clinic" ? "New booking request from your website" : "New booking request from your booking page",
        body: `${name} asked to book${args.service ? ` ${args.service}` : ""}${when ? ` on ${when}` : ""}. Call or WhatsApp them to confirm.`,
        data: { entityId: String(requestId), entityType: "clinic_web_request" },
        link: owner.kind === "clinic" ? "/dashboard/clinic/appointments?requests=1" : "/dashboard/physiotherapist/appointments?requests=1",
      },
    });
    return { ok: true, clinicName: owner.name, phone: owner.kind === "clinic" ? owner.clinic.contactPhone ?? null : null };
  },
});

/** Clinics with their page on, for /clinics (newest pages last so early clinics stay on top). */
export const listPublicClinics = query({
  args: { city: v.optional(v.string()) },
  handler: async (ctx, { city }) => {
    const pages = await ctx.db.query("clinicPublicPages").withIndex("by_enabled", (q) => q.eq("enabled", true)).take(500);
    const rows = [];
    for (const page of pages) {
      // Independent physios' pages are found through the physio directory, not /clinics
      if (!page.clinicId) continue;
      const clinic = await ctx.db.get(page.clinicId);
      // The demo clinic's page opens by its link in a sales demo, but isn't listed (convex/demo.ts)
      if (!clinic || clinic.status === "suspended" || clinic.isDemo) continue;
      if (city && !`${clinic.city ?? ""} ${clinic.state ?? ""}`.toLowerCase().includes(city.trim().toLowerCase())) continue;
      rows.push({
        slug: page.slug,
        name: clinic.name,
        headline: page.headline ?? null,
        logoUrl: clinic.logoUrl ?? null,
        city: clinic.city ?? null,
        state: clinic.state ?? null,
        specializations: (clinic.specializations ?? []).slice(0, 4),
        bookingOn: page.bookingOn,
      });
    }
    return rows;
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// The practice's side
// ─────────────────────────────────────────────────────────────────────────────

async function myPage(ctx: QueryCtx, practice: Practice) {
  if (practice.clinicId) {
    const clinicId = practice.clinicId;
    return await ctx.db.query("clinicPublicPages").withIndex("by_clinic", (q) => q.eq("clinicId", clinicId)).first();
  }
  const physioId = practice.physioId!;
  return (await ctx.db.query("clinicPublicPages").withIndex("by_physio", (q) => q.eq("physioId", physioId)).collect()).find((p) => !p.clinicId) ?? null;
}

/** Clinic settings › Public page, or the physio's Settings › Booking page. */
export const getMyPublicPage = query({
  args: {},
  handler: async (ctx) => {
    const practice = await getPracticeOrNull(ctx, "settings");
    if (!practice) return null;
    const page = await myPage(ctx, practice);
    let suggestedSlug: string;
    let hasHours: boolean;
    let hasServices: boolean;
    if (practice.clinic) {
      const clinic = practice.clinic;
      suggestedSlug = slugify(`${clinic.name}${clinic.city ? ` ${clinic.city}` : ""}`);
      hasHours = Object.values((clinic.workingHours ?? {}) as Record<string, DayHours>).some((d) => d?.active);
      hasServices = (clinic.priceList ?? []).length > 0;
    } else {
      const profile = practice.user.physiotherapistProfileId ? await ctx.db.get(practice.user.physiotherapistProfileId) : null;
      suggestedSlug = slugify(`${practice.name} physio`);
      hasHours = normalizeAvailabilitySchedule(profile?.availabilitySchedule, practiceZoneOf(profile)).weeklyHours.some((d) => d.isAvailable && d.slots.length > 0);
      hasServices = soloServices(profile).length > 0;
    }
    return {
      kind: practice.kind,
      suggestedSlug,
      hasHours,
      hasServices,
      page: page
        ? {
            slug: page.slug,
            enabled: page.enabled,
            headline: page.headline ?? null,
            showPrices: page.showPrices,
            showTeam: page.showTeam,
            bookingOn: page.bookingOn,
            minNoticeHours: page.minNoticeHours ?? 2,
            reviewLink: page.reviewLink ?? null,
          }
        : null,
    };
  },
});

export const saveMyPublicPage = mutation({
  args: {
    slug: v.string(),
    enabled: v.boolean(),
    headline: v.optional(v.string()),
    showPrices: v.boolean(),
    showTeam: v.boolean(),
    bookingOn: v.boolean(),
    minNoticeHours: v.optional(v.number()),
    reviewLink: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "settings", { write: true });
    const reviewLink = args.reviewLink?.trim() || undefined;
    if (reviewLink && (!/^https:\/\/\S+$/.test(reviewLink) || reviewLink.length > 500)) {
      throw new ConvexError("The review link should start with https:// (copy it from your Google Business Profile).");
    }
    const slug = slugify(args.slug);
    if (slug.length < 3) throw new ConvexError("The link needs at least 3 letters or numbers.");
    if (RESERVED_SLUGS.has(slug)) throw new ConvexError("That link is reserved. Try another.");
    const taken = await ctx.db.query("clinicPublicPages").withIndex("by_slug", (q) => q.eq("slug", slug)).first();
    if (taken && !inPractice(practice, taken)) throw new ConvexError("Someone else already uses that link. Try adding your area, e.g. -lekki.");
    const notice = args.minNoticeHours;
    if (notice !== undefined && (!Number.isFinite(notice) || notice < 0 || notice > 168)) throw new ConvexError("Notice must be 0 to 168 hours.");
    const fields = {
      slug,
      enabled: args.enabled,
      headline: args.headline?.trim().slice(0, 120) || undefined,
      showPrices: args.showPrices,
      showTeam: practice.kind === "clinic" ? args.showTeam : false,
      bookingOn: args.bookingOn,
      minNoticeHours: notice,
      reviewLink,
      updatedAt: Date.now(),
    };
    const existing = await myPage(ctx, practice);
    if (existing) await ctx.db.patch(existing._id, fields);
    else await ctx.db.insert("clinicPublicPages", { ...practiceKey(practice), ...fields });
    await logPracticeActivity(ctx, practice, {
      action: args.enabled ? "clinic_public_page_saved" : "clinic_public_page_off",
      entityType: "clinicPublicPage",
      entityId: slug,
    });
    return { slug, path: practice.kind === "clinic" ? `/c/${slug}` : `/p/${slug}` };
  },
});

/** Appointments › Website requests, oldest first. */
export const listWebRequests = query({
  args: {},
  handler: async (ctx) => {
    const practice = await getPracticeOrNull(ctx, "appointments");
    if (!practice) return [];
    const open = practice.clinicId
      ? await ctx.db
          .query("clinicWebRequests")
          .withIndex("by_clinic_and_status", (q) => q.eq("clinicId", practice.clinicId!).eq("status", "open"))
          .take(100)
      : (
          await ctx.db
            .query("clinicWebRequests")
            .withIndex("by_physio_and_status", (q) => q.eq("physioId", practice.physioId!).eq("status", "open"))
            .take(100)
        ).filter((r) => !r.clinicId);
    return open.map((r) => ({
      _id: r._id,
      name: r.name,
      phone: r.phone,
      email: r.email ?? null,
      service: r.service ?? null,
      requestedStart: r.requestedStart ?? null,
      durationMinutes: r.durationMinutes ?? null,
      message: r.message ?? null,
      createdAt: r.createdAt,
    }));
  },
});

/**
 * Book a website request: they're added as a patient (or matched to one already here), with the
 * clinician chosen, and the booking form opens for them. Or decline it.
 */
export const resolveWebRequest = mutation({
  args: {
    requestId: v.id("clinicWebRequests"),
    outcome: v.union(v.literal("book"), v.literal("declined")),
    clinicianId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "appointments", { write: true });
    const request = await ctx.db.get(args.requestId);
    if (!request || !inPractice(practice, request)) throw new ConvexError("Request not found.");
    if (request.status !== "open") throw new ConvexError("This request was already answered.");
    if (args.outcome === "declined") {
      await ctx.db.patch(request._id, { status: "declined", handledAt: Date.now(), handledBy: practice.user._id });
      return { patientId: null };
    }
    const [firstName, ...rest] = request.name.split(" ");
    const lastName = rest.join(" ") || "-";
    let patientId: Id<"users">;
    if (practice.kind === "solo") {
      const added = await addPhysioPatient(
        ctx,
        practice.user,
        { firstName, lastName, phoneNumber: request.phone, email: request.email, source: "existing_patient", mainComplaint: request.message?.slice(0, 300) },
        { notify: true }
      );
      if (!added.patientId) {
        // Already on Rehabify with that email: they were sent an invite to join your list
        await ctx.db.patch(request._id, { status: "booked", handledAt: Date.now(), handledBy: practice.user._id });
        return { patientId: null, invited: true };
      }
      patientId = added.patientId;
    } else {
      try {
        const enrolled = await enrolClinicPatient(
          ctx,
          practice.member!,
          { firstName, lastName, phoneNumber: request.phone, email: request.email, assignedClinicianId: args.clinicianId },
          { notify: true }
        );
        patientId = enrolled.patientId;
      } catch (err) {
        // Already one of the clinic's patients (same name and phone): use that record
        const existing = await ctx.db.query("users").withIndex("by_phone_number", (q) => q.eq("phoneNumber", request.phone)).collect();
        const match = existing.find((u) => u.role === "patient" && u.clinicId === practice.clinicId);
        if (!match) throw err;
        patientId = match._id;
      }
    }
    await ctx.db.patch(request._id, { status: "booked", handledAt: Date.now(), handledBy: practice.user._id, patientId });
    await logPracticeActivity(ctx, practice, {
      action: "clinic_web_request_booked",
      entityType: "clinicWebRequest",
      entityId: request._id,
      patientId,
    });
    return { patientId };
  },
});
