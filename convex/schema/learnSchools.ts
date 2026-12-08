import { defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Rehabify Learn schools, cities and the case of the week (Dec 2026). Functions in
 * convex/learnSchools.ts. Learners pick their school (or add it) and their city on the welcome step
 * or on /progress; points they earn also count for their school and city each month.
 */
export const learnSchoolTables = {
  learnSchools: defineTable({
    name: v.string(),
    // Lowercase words only, for matching ("university of lagos" = "University of Lagos (UNILAG)")
    key: v.string(),
    shortName: v.optional(v.string()), // e.g. UNILAG
    city: v.optional(v.string()),
    country: v.optional(v.string()),
    // Confirmed by the Rehabify team (shown with a tick; unconfirmed ones can be merged)
    verified: v.boolean(),
    members: v.number(),
    // A duplicate merged into another school by an admin
    mergedInto: v.optional(v.id("learnSchools")),
    createdBy: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_members", ["members"]),

  // Staff who see their school's dashboard (lecturers, clinical tutors), added by Learn admins.
  learnSchoolAdmins: defineTable({
    schoolId: v.id("learnSchools"),
    userId: v.id("users"),
    addedBy: v.id("users"),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_school", ["schoolId"]),

  // Points per school and per city per month (kept up to date as points are awarded).
  learnAreaMonthly: defineTable({
    month: v.string(), // "YYYY-MM" Lagos
    kind: v.union(v.literal("school"), v.literal("city")),
    key: v.string(), // school id, or the city key ("lagos|ng")
    label: v.string(),
    points: v.number(),
    // Learners who earned points for it this month
    learners: v.array(v.id("users")),
    updatedAt: v.number(),
  })
    .index("by_month_kind_points", ["month", "kind", "points"])
    .index("by_month_kind_key", ["month", "kind", "key"])
    .index("by_kind_key", ["kind", "key"]),

  // Case of the week (owner: "every Friday evening we discuss the case of the week together").
  learnCaseOfWeek: defineTable({
    week: v.string(), // the Monday it starts, "YYYY-MM-DD" Lagos
    caseSlug: v.string(),
    note: v.optional(v.string()),
    // The Friday evening Space for discussing it (made when the week is set)
    spaceId: v.optional(v.id("learnSpaces")),
    discussAt: v.number(),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_week", ["week"]),
};
