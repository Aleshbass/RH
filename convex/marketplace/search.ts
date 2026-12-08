// @ts-nocheck
/**
 * Marketplace Search & Discovery
 * Public queries for browsing and filtering physiotherapists.
 *
 * Every Rehabify physio charges the same standard price per service (lib/rehabify-services.ts),
 * so there's no price filter or sort. Only Rehabify network physios are listed: clinic members
 * work under their clinic's own terms.
 */

import { v } from "convex/values";
import { query, mutation, internalQuery } from "../_generated/server";
import { isPhysioNetworkEligible, offersServiceMode, recordProfileView, servesRehabifyNetwork } from "../physioSetup";
import { recordPatientView } from "../helpers/patientViews";
import { BOOKABLE_SERVICE_IDS, getService, isBookableServiceId } from "../../lib/rehabify-services";
import { normalizeAvailabilitySchedule, practiceZoneOf } from "../calendar/availability";
import { fitsAvailability, languageOptions, speaks } from "../helpers/searchFilters";

/** Public coordinates are rounded to about 1 km so a physio's home or clinic address isn't exposed. */
function approxCoord(value?: number): number | undefined {
  return typeof value === "number" ? Math.round(value * 100) / 100 : value;
}

/** The Rehabify services this physio offers (virtual ones, plus home ones if they visit). */
function servicesOffered(profile: any): string[] {
  return BOOKABLE_SERVICE_IDS.filter((id) => {
    const mode = getService(id)!.mode;
    return mode === "virtual" ? profile?.offersOnlineSessions !== false : Boolean(profile?.offersInPersonSessions) && (profile?.coveredZoneIds?.length ?? 0) > 0;
  });
}

/**
 * Search and filter physiotherapists in the marketplace
 * Public access - no authentication required
 */
export const searchPhysiotherapists = query({
  args: {
    // Search
    searchQuery: v.optional(v.string()),

    // Filters
    specializations: v.optional(v.array(v.string())),
    location: v.optional(v.string()),
    minPrice: v.optional(v.number()), // in Naira
    maxPrice: v.optional(v.number()), // in Naira
    availability: v.optional(v.string()), // "morning", "evening", "weekend" (from weekly hours)
    verifiedOnly: v.optional(v.boolean()),
    offersOnline: v.optional(v.boolean()),
    offersInPerson: v.optional(v.boolean()),
    minYearsExperience: v.optional(v.number()),
    // Home visits in these travel zones (an area, or every zone in a city)
    zoneIds: v.optional(v.array(v.id("travelZones"))),
    language: v.optional(v.string()),
    // The physio's gender, for patients who prefer one; never shown in results
    gender: v.optional(v.union(v.literal("female"), v.literal("male"))),

    // Sorting
    sortBy: v.optional(v.string()), // "verified", "price_low", "price_high", "experience", "rating"

    // Pagination
    limit: v.optional(v.number()),
    offset: v.optional(v.number()),
  },

  handler: async (ctx, args) => {
    const limit = args.limit || 20;
    const offset = args.offset || 0;

    // Get all physiotherapist profiles (including those without explicit marketplace toggle)
    const allPhysios = await ctx.db
      .query("physiotherapistProfiles")
      .take(2000);

    // Profile-only checks first (opted out, clinic members, the filters below), so the
    // eligibility reads only run for physios who could be shown
    let candidates = allPhysios.filter(
      (profile) => profile.isAvailableOnMarketplace !== false && servesRehabifyNetwork(profile)
    );
    // Languages listed by anyone who could be shown, for the filter (before it narrows the list)
    const languages = languageOptions(candidates.map((p) => p.languagesSpoken));

    if (args.zoneIds && args.zoneIds.length > 0) {
      const wanted = new Set<string>(args.zoneIds);
      candidates = candidates.filter((p) => p.offersInPersonSessions && (p.coveredZoneIds ?? []).some((z) => wanted.has(z)));
    }
    if (args.language) candidates = candidates.filter((p) => speaks(p.languagesSpoken, args.language));
    if (args.gender) candidates = candidates.filter((p) => p.gender === args.gender);
    if (args.availability) {
      candidates = candidates.filter((p) =>
        fitsAvailability(normalizeAvailabilitySchedule(p.availabilitySchedule, practiceZoneOf(p)).weeklyHours, args.availability)
      );
    }

    if (args.specializations && args.specializations.length > 0) {
      candidates = candidates.filter((p) => {
        const physioSpecs = p.specializations || [];
        return args.specializations.some((spec) =>
          physioSpecs.some((pSpec) =>
            pSpec.toLowerCase().includes(spec.toLowerCase())
          )
        );
      });
    }

    if (args.location) {
      candidates = candidates.filter(
        (p) => p.location?.toLowerCase() === args.location.toLowerCase()
      );
    }

    // minPrice / maxPrice are accepted for old clients but ignored: prices are standard.

    if (args.verifiedOnly) {
      candidates = candidates.filter(
        (p) =>
          p.verificationBadge?.status === "verified" ||
          p.verificationBadge?.status === "pro_verified"
      );
    }

    if (args.offersOnline !== undefined) {
      candidates = candidates.filter(
        (p) => p.offersOnlineSessions === args.offersOnline
      );
    }

    if (args.offersInPerson !== undefined) {
      candidates = candidates.filter(
        (p) => p.offersInPersonSessions === args.offersInPerson
      );
    }

    if (args.minYearsExperience !== undefined) {
      candidates = candidates.filter(
        (p) => (p.yearsOfExperience || 0) >= args.minYearsExperience
      );
    }

    // Get user details for each physiotherapist
    const physiosWithDetails = await Promise.all(
      candidates.map(async (profile) => {
        const user = await ctx.db.get(profile.userId);
        if (!user) return null;

        // Approved, listed, required setup finished, and in the Rehabify network
        if (!(await isPhysioNetworkEligible(ctx, profile.userId))) {
          return null;
        }

        return {
          ...profile,
          user,
        };
      })
    );

    // Filter out nulls
    let filteredPhysios = physiosWithDetails.filter((p) => p !== null);

    // The name lives on the user, so the text search runs after the lookup
    if (args.searchQuery) {
      const query = args.searchQuery.toLowerCase();
      filteredPhysios = filteredPhysios.filter((p) => {
        const fullName = `${p.user.firstName} ${p.user.lastName}`.toLowerCase();
        const bio = (p.bio || "").toLowerCase();
        const specs = (p.specializations || []).join(" ").toLowerCase();

        return (
          fullName.includes(query) ||
          bio.includes(query) ||
          specs.includes(query)
        );
      });
    }

    // Sorting
    const sortBy = args.sortBy || "verified";
    // Bought with reward points (rewards.ts): featured goes first on the default sort among
    // physios who already match; a referral boost only breaks ties.
    const now = Date.now();
    const featured = (p: (typeof filteredPhysios)[number]) =>
      p.featuredStatus?.isFeatured && (p.featuredStatus.featuredUntil ?? 0) > now ? 1 : 0;
    const boosted = (p: (typeof filteredPhysios)[number]) => ((p.referralBoostUntil ?? 0) > now ? 1 : 0);

    filteredPhysios.sort((a, b) => {
      // For verified sort, prioritize verified first
      if (sortBy === "verified") {
        if (featured(a) !== featured(b)) return featured(b) - featured(a);

        const aVerified = a.verificationBadge?.status !== "none" ? 1 : 0;
        const bVerified = b.verificationBadge?.status !== "none" ? 1 : 0;

        if (aVerified !== bVerified) {
          return bVerified - aVerified;
        }

        // Secondary: highest rated
        return (b.averageRating || 0) - (a.averageRating || 0) || boosted(b) - boosted(a);
      }

      // For other sorts, apply directly
      switch (sortBy) {
        case "experience":
          return (b.yearsOfExperience || 0) - (a.yearsOfExperience || 0) || boosted(b) - boosted(a);
        case "rating":
          const ratingDiff = (b.averageRating || 0) - (a.averageRating || 0);
          if (ratingDiff !== 0) return ratingDiff;
          // Secondary: more reviews
          return (b.reviewCount || 0) - (a.reviewCount || 0) || boosted(b) - boosted(a);
        default:
          return boosted(b) - boosted(a);
      }
    });

    // Pagination
    const total = filteredPhysios.length;
    const paginatedPhysios = filteredPhysios.slice(offset, offset + limit);

    // Format response
    const results = paginatedPhysios.map((p) => ({
      id: p.userId,
      profileId: p._id,
      fullName: `${p.user.firstName} ${p.user.lastName}`,
      firstName: p.user.firstName,
      lastName: p.user.lastName,
      imageUrl: p.user.imageUrl,
      credentials: [
        p.certificationBoard,
        p.licenseNumber ? "Licensed Physiotherapist" : null,
      ].filter(Boolean),
      bio: p.bio,
      specializations: p.specializations || [],
      yearsOfExperience: p.yearsOfExperience || 0,
      location: p.location,
      latitude: approxCoord(p.latitude),
      longitude: approxCoord(p.longitude),
      servicesOffered: servicesOffered(p),
      averageRating: p.averageRating || 0,
      reviewCount: p.reviewCount || 0,
      isVerified:
        p.verificationBadge?.status === "verified" ||
        p.verificationBadge?.status === "pro_verified",
      verificationBadge: p.verificationBadge,
      isFeatured: featured(p) === 1,
      offersOnlineSessions: p.offersOnlineSessions !== false,
      offersInPersonSessions: p.offersInPersonSessions || false,
      profileViews: p.profileViews || 0,
    }));

    return {
      results,
      total,
      offset,
      limit,
      hasMore: offset + limit < total,
      languages,
    };
  },
});

/**
 * Get full physiotherapist profile for marketplace
 */
export const getPhysiotherapistProfile = query({
  args: {
    physiotherapistId: v.id("users"),
  },

  handler: async (ctx, args) => {
    const profile = await ctx.db
      .query("physiotherapistProfiles")
      .withIndex("by_user_id", (q) => q.eq("userId", args.physiotherapistId))
      .first();

    // Return null ONLY if explicitly opted out
    if (profile && profile.isAvailableOnMarketplace === false) {
      return null;
    }

    const user = await ctx.db.get(args.physiotherapistId);
    if (!user) {
      return null;
    }

    // Approved, listed, required setup finished, and in the Rehabify network
    if (!(await isPhysioNetworkEligible(ctx, args.physiotherapistId))) {
      return null;
    }

    // Get reviews
    const reviews = await ctx.db
      .query("marketplaceReviews")
      .withIndex("by_physio_and_status", (q) =>
        q.eq("physiotherapistId", args.physiotherapistId).eq("status", "approved")
      )
      .order("desc")
      .take(10);

    // Get reviews with patient details
    const reviewsWithDetails = await Promise.all(
      reviews.map(async (review) => {
        const patient = await ctx.db.get(review.patientId);
        return {
          ...review,
          patientName: patient
            ? `${patient.firstName} ${patient.lastName}`
            : "Anonymous",
          patientImage: patient?.imageUrl,
        };
      })
    );

    return {
      id: user._id,
      profileId: profile?._id,
      fullName: `${user.firstName || ""} ${user.lastName || ""}`.trim() || "Physiotherapist",
      firstName: user.firstName || "",
      lastName: user.lastName || "",
      // Public query: no email or phone. Patients reach the physio through bookings and chat.
      imageUrl: user.imageUrl,
      credentials: [
        profile?.certificationBoard,
        profile?.licenseNumber ? "Licensed Physiotherapist" : null,
      ].filter(Boolean),
      bio: profile?.bio || "",
      specializations: profile?.specializations || [],
      yearsOfExperience: profile?.yearsOfExperience || 0,
      location: profile?.location,
      latitude: approxCoord(profile?.latitude),
      longitude: approxCoord(profile?.longitude),
      languagesSpoken: profile?.languagesSpoken || [],

      // Services (standard Rehabify prices come from serviceTariffs.getCatalogue)
      servicesOffered: servicesOffered(profile),
      coveredZoneIds: profile?.offersInPersonSessions ? profile?.coveredZoneIds ?? [] : [],

      // Ratings
      averageRating: profile?.averageRating || 0,
      reviewCount: profile?.reviewCount || 0,
      reviews: reviewsWithDetails,

      // Verification
      isVerified:
        profile?.verificationBadge?.status === "verified" ||
        profile?.verificationBadge?.status === "pro_verified",
      verificationBadge: profile?.verificationBadge || { status: "none" },

      // Availability
      offersOnlineSessions: profile?.offersOnlineSessions !== false,
      offersInPersonSessions: Boolean(profile?.offersInPersonSessions),
      availabilitySchedule: profile?.availabilitySchedule,

      // Stats
      profileViews: profile?.profileViews || 0,
      bookingsThroughMarketplace: profile?.bookingsThroughMarketplace || 0,
    };
  },
});

/**
 * Get marketplace statistics
 */
export const getMarketplaceStats = internalQuery({
  handler: async (ctx) => {
    const allPhysios = await ctx.db
      .query("physiotherapistProfiles")
      .filter((q) => q.eq(q.field("isAvailableOnMarketplace"), true))
      .collect();

    const verifiedCount = allPhysios.filter(
      (p) =>
        p.verificationBadge?.status === "verified" ||
        p.verificationBadge?.status === "pro_verified"
    ).length;

    const locations = [...new Set(allPhysios.map((p) => p.location).filter(Boolean))];
    const specializations = [
      ...new Set(
        allPhysios.flatMap((p) => p.specializations || [])
      ),
    ];

    return {
      totalPhysiotherapists: allPhysios.length,
      verifiedPhysiotherapists: verifiedCount,
      locations,
      specializations,
    };
  },
});

/**
 * Increment profile view count
 * Call this from the client when someone views a profile
 */
export const incrementProfileView = mutation({
  args: {
    physiotherapistId: v.id("users"),
  },

  handler: async (ctx, args) => {
    const profile = await ctx.db
      .query("physiotherapistProfiles")
      .withIndex("by_user_id", (q) => q.eq("userId", args.physiotherapistId))
      .first();

    if (!profile) {
      return { success: false };
    }

    await recordProfileView(ctx, args.physiotherapistId);

    // A signed-in patient: note who they looked at, so the care team can help them choose
    const identity = await ctx.auth.getUserIdentity();
    if (identity) {
      const viewer = await ctx.db
        .query("users")
        .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
        .unique();
      if (viewer?.role === "patient" && viewer._id !== args.physiotherapistId) {
        await recordPatientView(ctx, viewer._id, args.physiotherapistId);
      }
    }

    return { success: true };
  },
});

/**
 * Resolve a booking slug to a user ID.
 * Used by the /book/[slug] page to support short URLs like /book/eniola-ojuko
 */
export const resolveBookingSlug = query({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    const profile = await ctx.db
      .query("physiotherapistProfiles")
      .withIndex("by_bookingSlug", (q) => q.eq("bookingSlug", args.slug))
      .first();

    if (!profile) return null;
    return { userId: profile.userId, profileId: profile._id };
  },
});

/**
 * Ensure a physiotherapist has a booking slug.
 * Auto-generates from user name if not set, appending a short suffix on collisions.
 */
export const ensureBookingSlug = mutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    // Only the physio themselves (or an admin) can set their booking link
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const caller = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();
    if (!caller || (caller._id !== args.userId && caller.role !== "admin")) return null;

    const profile = await ctx.db
      .query("physiotherapistProfiles")
      .withIndex("by_user_id", (q) => q.eq("userId", args.userId))
      .first();

    if (!profile) return null;
    if (profile.bookingSlug) return profile.bookingSlug;

    const user = await ctx.db.get(args.userId);
    if (!user) return null;

    // Generate slug from name
    const base = `${user.firstName || ""}-${user.lastName || ""}`
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
      || "physio";

    // Check for collisions and append suffix if needed
    let slug = base;
    let attempt = 0;
    while (attempt < 10) {
      const existing = await ctx.db
        .query("physiotherapistProfiles")
        .withIndex("by_bookingSlug", (q) => q.eq("bookingSlug", slug))
        .first();
      if (!existing) break;
      attempt++;
      slug = `${base}-${Math.random().toString(36).slice(2, 5)}`;
    }

    await ctx.db.patch(profile._id, { bookingSlug: slug });
    return slug;
  },
});

/**
 * Physios who can deliver a Rehabify service, for the service-first booking page (/get-care).
 * Home services need the patient's travel zone; only physios covering it are returned.
 */
export const findPhysiosForService = query({
  args: {
    serviceId: v.string(),
    zoneId: v.optional(v.id("travelZones")),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    if (!isBookableServiceId(args.serviceId)) return [];
    const service = getService(args.serviceId)!;
    const zoneId = service.mode === "home" ? args.zoneId ?? null : null;
    if (service.mode === "home" && !zoneId) return [];

    const profiles = await ctx.db.query("physiotherapistProfiles").take(2000);
    const results = [];
    for (const profile of profiles) {
      // Cheap checks first; isPhysioNetworkEligible then confirms approval and setup
      if (profile.isAvailableOnMarketplace === false || !servesRehabifyNetwork(profile)) continue;
      if (!offersServiceMode(profile, service.mode, zoneId)) continue;
      if (!(await isPhysioNetworkEligible(ctx, profile.userId, { serviceId: args.serviceId, zoneId }))) continue;
      const user = await ctx.db.get(profile.userId);
      if (!user) continue;
      results.push({
        id: profile.userId,
        fullName: `${user.firstName || ""} ${user.lastName || ""}`.trim() || "Physiotherapist",
        imageUrl: user.imageUrl,
        bio: profile.bio || "",
        specializations: profile.specializations || [],
        yearsOfExperience: profile.yearsOfExperience || 0,
        location: profile.location,
        averageRating: profile.averageRating || 0,
        reviewCount: profile.reviewCount || 0,
        isVerified: profile.verificationBadge?.status === "verified" || profile.verificationBadge?.status === "pro_verified",
        bookingSlug: profile.bookingSlug ?? null,
      });
    }
    results.sort(
      (a, b) =>
        Number(b.isVerified) - Number(a.isVerified) ||
        b.averageRating - a.averageRating ||
        b.yearsOfExperience - a.yearsOfExperience
    );
    return results.slice(0, Math.min(Math.max(args.limit ?? 24, 1), 60));
  },
});
