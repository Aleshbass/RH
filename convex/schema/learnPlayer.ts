import { defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Rehabify Learn lesson player (Dec 2026). Functions in convex/learnPlayer.ts; rules in
 * lib/learn/player.ts. Lesson chapters live on learnVideoLessons.chapters.
 */
export const learnPlayerTables = {
  // Netflix-style lesson ratings: one per learner per lesson. Reasons and a note only on a
  // thumbs-down. Course editors see counts and anonymous notes (Admin › Learn › a course).
  learnLessonRatings: defineTable({
    userId: v.id("users"),
    lessonId: v.id("learnVideoLessons"),
    courseId: v.id("learnVideoCourses"),
    rating: v.union(v.literal("down"), v.literal("up"), v.literal("love")),
    reasons: v.optional(v.array(v.string())),
    note: v.optional(v.string()),
    // Rated by an admin previewing the course: kept, but left out of the counts
    staff: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user_lesson", ["userId", "lessonId"])
    .index("by_course", ["courseId", "updatedAt"]),
};
