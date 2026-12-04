/**
 * The clinic's public page and online booking (owner, 4 Dec 2026): /c/<slug> shows the clinic,
 * its services and team, and lets anyone ask to book a free time without an account. The request
 * lands in Appointments › Website requests; the front desk adds them as a patient and books it.
 * Clinics are listed at /clinics once their page is on.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  enrolClinicPatient,
  getClinicMemberOrNull,
  getClinicStaffUserIds,
  requireClinicWrite,
} from "./clinicTools";
import { normalizePhone } from "./helpers/partnerShared";
import { insertNotification } from "./helpers/pushNotify";
import { logClinicActivity } from "./helpers/clinicActivity";
import { zonedDateKey, zonedDateTimeToUtc, zonedTimeKey } from "./helpers/lagosTime";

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

/** A clinic that can be shown in public: page on, clinic not suspended. */
async function publicPageBySlug(ctx: QueryCtx, slug: string) {
  const page = await ctx.db
    .query("clinicPublicPages")
    .withIndex("by_slug", (q) => q.eq("slug", slug.toLowerCase()))
    .first();
  if (!page || !page.enabled) return null;
  const clinic = await ctx.db.get(page.clinicId);
  if (!clinic || clinic.status === "suspended") return null;
  return { page, clinic };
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

/**
 * Start times on a day (every 30 minutes within opening hours) when at least one clinician has
 * no visit, with the clinic's notice. Times are Lagos wall-clock "HH:MM".
 */
async function freeTimesOn(ctx: QueryCtx, clinic: Doc<"clinics">, page: Doc<"clinicPublicPages">, date: string, lengthMinutes: number) {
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
  const earliest = Date.now() + (page.minNoticeHours ?? 2) * 60 * 60 * 1000;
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

/** Everything the clinic's public page shows. Null when the page is off or doesn't exist. */
export const getPublicClinic = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    const found = await publicPageBySlug(ctx, slug);
    if (!found) return null;
    const { page, clinic } = found;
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
            name: `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || "Physiotherapist",
            imageUrl: user.imageUrl ?? null,
            specializations: (profile?.specializations ?? []).slice(0, 4),
          };
        })
      );
    }
    const hours = (clinic.workingHours ?? {}) as Record<string, DayHours>;
    return {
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

/** Free start times on a day for the public booking form (Lagos "HH:MM"). */
export const getPublicFreeTimes = query({
  args: { slug: v.string(), date: v.string(), lengthMinutes: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const found = await publicPageBySlug(ctx, args.slug);
    if (!found || !found.page.bookingOn) return [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)) return [];
    const today = zonedDateKey(Date.now(), ZONE);
    const last = zonedDateKey(Date.now() + 60 * DAY, ZONE);
    if (args.date < today || args.date > last) return [];
    const length = Math.min(180, Math.max(15, Math.round(args.lengthMinutes ?? 60)));
    return await freeTimesOn(ctx, found.clinic, found.page, args.date, length);
  },
});

/** A visitor asks to book. The clinic confirms by phone or WhatsApp and books it. */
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
    if (!found || !found.page.bookingOn) throw new ConvexError("This clinic isn't taking online requests right now. Please call them.");
    const { clinic, page } = found;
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
      const free = await freeTimesOn(ctx, clinic, page, args.date, length);
      if (!free.includes(args.time)) throw new ConvexError("That time was just taken. Please pick another.");
      requestedStart = zonedDateTimeToUtc(args.date, args.time, ZONE);
    }

    // Not more than three open requests from one number at one clinic
    const earlier = await ctx.db.query("clinicWebRequests").withIndex("by_phone", (q) => q.eq("phone", phone)).collect();
    if (earlier.filter((r) => r.clinicId === clinic._id && r.status === "open").length >= 3) {
      throw new ConvexError(`You already have requests waiting with ${clinic.name}. They'll contact you soon.`);
    }
    if (earlier.filter((r) => r.createdAt > Date.now() - DAY).length >= 6) throw new ConvexError("Too many requests from this number today.");

    const requestId = await ctx.db.insert("clinicWebRequests", {
      clinicId: clinic._id,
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
      ? new Date(requestedStart).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: ZONE })
      : null;
    await insertNotification(ctx, {
      userId: clinic.ownerId,
      type: "clinic_booking_request",
      priority: "high",
      status: "pending",
      createdAt: Date.now(),
      payload: {
        title: "New booking request from your website",
        body: `${name} asked to book${args.service ? ` ${args.service}` : ""}${when ? ` on ${when}` : ""}. Call or WhatsApp them to confirm.`,
        data: { entityId: String(requestId), entityType: "clinic_web_request" },
        link: "/dashboard/clinic/appointments?requests=1",
      },
    });
    return { ok: true, clinicName: clinic.name, phone: clinic.contactPhone ?? null };
  },
});

/** Clinics with their page on, for /clinics (newest pages last so early clinics stay on top). */
export const listPublicClinics = query({
  args: { city: v.optional(v.string()) },
  handler: async (ctx, { city }) => {
    const pages = await ctx.db.query("clinicPublicPages").withIndex("by_enabled", (q) => q.eq("enabled", true)).take(500);
    const rows = [];
    for (const page of pages) {
      const clinic = await ctx.db.get(page.clinicId);
      if (!clinic || clinic.status === "suspended") continue;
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
// The clinic's side
// ─────────────────────────────────────────────────────────────────────────────

/** Clinic settings › Public page. */
export const getMyPublicPage = query({
  args: {},
  handler: async (ctx) => {
    const member = await getClinicMemberOrNull(ctx, "settings");
    if (!member) return null;
    const page = await ctx.db.query("clinicPublicPages").withIndex("by_clinic", (q) => q.eq("clinicId", member.clinic._id)).first();
    return {
      suggestedSlug: slugify(`${member.clinic.name}${member.clinic.city ? ` ${member.clinic.city}` : ""}`),
      hasHours: Object.values((member.clinic.workingHours ?? {}) as Record<string, DayHours>).some((d) => d?.active),
      hasServices: (member.clinic.priceList ?? []).length > 0,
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
    const member = await requireClinicWrite(ctx, "settings");
    const reviewLink = args.reviewLink?.trim() || undefined;
    if (reviewLink && (!/^https:\/\/\S+$/.test(reviewLink) || reviewLink.length > 500)) {
      throw new ConvexError("The review link should start with https:// (copy it from your Google Business Profile).");
    }
    const slug = slugify(args.slug);
    if (slug.length < 3) throw new ConvexError("The link needs at least 3 letters or numbers.");
    if (RESERVED_SLUGS.has(slug)) throw new ConvexError("That link is reserved. Try another.");
    const taken = await ctx.db.query("clinicPublicPages").withIndex("by_slug", (q) => q.eq("slug", slug)).first();
    if (taken && taken.clinicId !== member.clinic._id) throw new ConvexError("Another clinic already uses that link. Try adding your area, e.g. -lekki.");
    const notice = args.minNoticeHours;
    if (notice !== undefined && (!Number.isFinite(notice) || notice < 0 || notice > 168)) throw new ConvexError("Notice must be 0 to 168 hours.");
    const fields = {
      slug,
      enabled: args.enabled,
      headline: args.headline?.trim().slice(0, 120) || undefined,
      showPrices: args.showPrices,
      showTeam: args.showTeam,
      bookingOn: args.bookingOn,
      minNoticeHours: notice,
      reviewLink,
      updatedAt: Date.now(),
    };
    const existing = await ctx.db.query("clinicPublicPages").withIndex("by_clinic", (q) => q.eq("clinicId", member.clinic._id)).first();
    if (existing) await ctx.db.patch(existing._id, fields);
    else await ctx.db.insert("clinicPublicPages", { clinicId: member.clinic._id, ...fields });
    await logClinicActivity(ctx, {
      clinicId: member.clinic._id,
      actorUserId: member.user._id,
      action: args.enabled ? "clinic_public_page_saved" : "clinic_public_page_off",
      entityType: "clinicPublicPage",
      entityId: slug,
    });
    return { slug };
  },
});

/** Appointments › Website requests, oldest first. */
export const listWebRequests = query({
  args: {},
  handler: async (ctx) => {
    const member = await getClinicMemberOrNull(ctx, "appointments");
    if (!member) return [];
    const open = await ctx.db
      .query("clinicWebRequests")
      .withIndex("by_clinic_and_status", (q) => q.eq("clinicId", member.clinic._id).eq("status", "open"))
      .take(100);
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
    const member = await requireClinicWrite(ctx, "appointments");
    const request = await ctx.db.get(args.requestId);
    if (!request || request.clinicId !== member.clinic._id) throw new ConvexError("Request not found.");
    if (request.status !== "open") throw new ConvexError("This request was already answered.");
    if (args.outcome === "declined") {
      await ctx.db.patch(request._id, { status: "declined", handledAt: Date.now(), handledBy: member.user._id });
      return { patientId: null };
    }
    const [firstName, ...rest] = request.name.split(" ");
    const lastName = rest.join(" ") || "-";
    let patientId: Id<"users">;
    try {
      const enrolled = await enrolClinicPatient(
        ctx,
        member,
        { firstName, lastName, phoneNumber: request.phone, email: request.email, assignedClinicianId: args.clinicianId },
        { notify: true }
      );
      patientId = enrolled.patientId;
    } catch (err) {
      // Already one of the clinic's patients (same name and phone): use that record
      const existing = await ctx.db.query("users").withIndex("by_phone_number", (q) => q.eq("phoneNumber", request.phone)).collect();
      const match = existing.find((u) => u.role === "patient" && u.clinicId === member.clinic._id);
      if (!match) throw err;
      patientId = match._id;
    }
    await ctx.db.patch(request._id, { status: "booked", handledAt: Date.now(), handledBy: member.user._id, patientId });
    await logClinicActivity(ctx, {
      clinicId: member.clinic._id,
      actorUserId: member.user._id,
      action: "clinic_web_request_booked",
      entityType: "clinicWebRequest",
      entityId: request._id,
      patientId,
    });
    return { patientId };
  },
});
