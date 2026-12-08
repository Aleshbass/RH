import { defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Rehabify Learn community rooms and Spaces (learnCommunity.ts, learnSpaces.ts). Owner 2026-11-12:
 * one community, but students only ever see Learn rooms; the approved-physio community
 * (communityPosts) stays separate and physio-only.
 */
export const learnSocialTables = {
  // A room: "open" for every Learn member, or "course" for one course's learners (made on first post)
  learnRooms: defineTable({
    slug: v.string(), // "student-lounge", "course-<courseId>", "msk-program", "group-<groupId>"
    title: v.string(),
    description: v.optional(v.string()),
    kind: v.union(v.literal("open"), v.literal("course"), v.literal("program"), v.literal("group")),
    courseId: v.optional(v.id("learnVideoCourses")),
    groupId: v.optional(v.id("learnGroups")), // kind "group": only its members (and Learn admins) see it
    order: v.number(),
    archived: v.optional(v.boolean()),
    postCount: v.number(),
    lastActivityAt: v.optional(v.number()),
    createdBy: v.optional(v.id("users")),
    createdAt: v.number(),
  })
    .index("by_slug", ["slug"])
    .index("by_order", ["order"]),

  learnPosts: defineTable({
    roomId: v.id("learnRooms"),
    authorId: v.id("users"),
    // "teach": a learner explains a topic to others (peer learning, Dec 2026)
    kind: v.union(v.literal("question"), v.literal("discussion"), v.literal("teach")),
    title: v.string(),
    body: v.string(),
    mentions: v.optional(v.array(v.id("users"))), // people tagged with @Name (Mary 2026-11-17)
    // Dec 2026: up to 4 pictures (Convex storage, shrunk in the browser), a YouTube video, the skill
    // a teaching post covers, and the Rehabify team's "Reviewed" mark (quality check)
    images: v.optional(v.array(v.object({ storageId: v.id("_storage"), width: v.optional(v.number()), height: v.optional(v.number()) }))),
    youtubeId: v.optional(v.string()),
    skill: v.optional(v.string()),
    reviewed: v.optional(v.object({ by: v.id("users"), at: v.number(), note: v.optional(v.string()) })),
    saveCount: v.optional(v.number()),
    status: v.union(v.literal("open"), v.literal("hidden")),
    replyCount: v.number(),
    helpfulCount: v.number(),
    reportCount: v.number(),
    lastActivityAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_room_activity", ["roomId", "lastActivityAt"])
    .index("by_activity", ["lastActivityAt"])
    .index("by_author", ["authorId", "createdAt"])
    .index("by_kind_activity", ["kind", "lastActivityAt"]),

  // Saved posts (peer learning, Dec 2026): a learner's bookmarks, shown in their portfolio
  learnSaves: defineTable({
    userId: v.id("users"),
    postId: v.id("learnPosts"),
    note: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_user", ["userId", "createdAt"])
    .index("by_user_post", ["userId", "postId"])
    .index("by_post", ["postId"]),

  learnReplies: defineTable({
    postId: v.id("learnPosts"),
    authorId: v.id("users"),
    body: v.string(),
    mentions: v.optional(v.array(v.id("users"))),
    status: v.union(v.literal("open"), v.literal("hidden")),
    helpfulCount: v.number(),
    reportCount: v.number(),
    createdAt: v.number(),
  }).index("by_post", ["postId", "createdAt"]),

  // "Helpful" marks, one per person per post or reply
  learnHelpful: defineTable({
    userId: v.id("users"),
    targetType: v.union(v.literal("post"), v.literal("reply")),
    targetId: v.string(),
    createdAt: v.number(),
  })
    .index("by_user_target", ["userId", "targetType", "targetId"])
    // Who loved a post or reply ("Loved by Tijjani and 3 others", Mary 2026-11-17)
    .index("by_target", ["targetType", "targetId", "createdAt"]),

  learnReports: defineTable({
    userId: v.id("users"),
    targetType: v.union(v.literal("post"), v.literal("reply")),
    targetId: v.string(),
    reason: v.string(),
    resolvedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_target", ["targetType", "targetId"])
    .index("by_open", ["resolvedAt", "createdAt"]),

  // A live audio room (Stream "audio_room" call). Hosts: admins and approved Rehabify physios.
  learnSpaces: defineTable({
    title: v.string(),
    description: v.optional(v.string()),
    hostId: v.id("users"),
    status: v.union(v.literal("scheduled"), v.literal("live"), v.literal("ended"), v.literal("cancelled")),
    scheduledFor: v.optional(v.number()),
    startedAt: v.optional(v.number()),
    endedAt: v.optional(v.number()),
    callId: v.string(), // Stream call id (audio_room:<callId>)
    peakListeners: v.optional(v.number()),
    reminderCount: v.number(),
    groupId: v.optional(v.id("learnGroups")), // a group-only Space: only its members (and Learn admins) see it
    createdAt: v.number(),
  })
    .index("by_status_time", ["status", "scheduledFor"])
    .index("by_created", ["createdAt"]),

  learnSpaceReminders: defineTable({
    spaceId: v.id("learnSpaces"),
    userId: v.id("users"),
    notifiedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_space", ["spaceId"])
    .index("by_user_space", ["userId", "spaceId"]),

  // Who's on stage in a live Space: a raised hand, or a speaker the host invited up.
  // Listeners have no row. Stream enforces the microphone (send-audio is granted to speakers).
  learnSpaceSeats: defineTable({
    spaceId: v.id("learnSpaces"),
    userId: v.id("users"),
    streamUserId: v.string(), // Clerk id, the person's Stream user id
    state: v.union(v.literal("hand"), v.literal("speaker")),
    updatedAt: v.number(),
  })
    .index("by_space", ["spaceId", "updatedAt"])
    .index("by_space_user", ["spaceId", "userId"]),

  // Learn super admins (Mary 2026-11-14): every Learn admin power, none of the rest of the platform.
  // A flag row, not a role, so a physio or instructor keeps their own account type. Platform admins add them.
  learnAdmins: defineTable({
    userId: v.id("users"),
    addedBy: v.id("users"),
    addedAt: v.number(),
  }).index("by_user", ["userId"]),

  // Super admins added before they had an account (owner 2026-11-16): the first sign-in with this
  // (verified) email makes them a super admin (learnAdmins.ts claimLearnAdminInvite).
  learnAdminInvites: defineTable({
    email: v.string(), // lower-cased
    addedBy: v.id("users"),
    createdAt: v.number(),
  }).index("by_email", ["email"]),

  // Small groups for group activities (Mary 2026-11-14): Learn admins create them and assign people.
  // Each group has a private community room (learnRooms kind "group") and can hold group-only Spaces.
  learnGroups: defineTable({
    name: v.string(),
    description: v.optional(v.string()),
    color: v.string(), // a key from GROUP_COLORS in learnGroups.ts
    // The group's picture (user 2026-11-17): set by Learn admins or the group's champion
    imageStorageId: v.optional(v.id("_storage")),
    roomId: v.optional(v.id("learnRooms")),
    memberCount: v.number(),
    archived: v.optional(v.boolean()),
    // Mary 2026-11-17: people pick their group when they join Learn. capacity: how many can join
    // (default 40, helpers/learnGroupRules.ts); openToJoin false hides it from the picker.
    capacity: v.optional(v.number()),
    openToJoin: v.optional(v.boolean()),
    // Group home (owner 2026-11-15): a note the lead pins at the top, and an invite link anyone
    // signed in to Learn can use to join (off when unset; a new code replaces the old link)
    announcement: v.optional(v.object({ text: v.string(), by: v.id("users"), at: v.number() })),
    inviteCode: v.optional(v.string()),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_created", ["createdAt"])
    .index("by_invite", ["inviteCode"]),

  learnGroupMembers: defineTable({
    groupId: v.id("learnGroups"),
    userId: v.id("users"),
    role: v.union(v.literal("member"), v.literal("lead")),
    addedBy: v.id("users"),
    addedAt: v.number(),
  })
    .index("by_group", ["groupId", "addedAt"])
    .index("by_user", ["userId"])
    .index("by_group_user", ["groupId", "userId"]),

  // Work a lead sets the group (owner 2026-11-15): a course, one lesson or a simulation case, with an
  // optional due date. Who has done it is worked out from course progress and case attempts.
  learnGroupAssignments: defineTable({
    groupId: v.id("learnGroups"),
    kind: v.union(v.literal("course"), v.literal("lesson"), v.literal("sim")),
    courseId: v.optional(v.id("learnVideoCourses")), // course, and the lesson's course
    lessonId: v.optional(v.id("learnVideoLessons")),
    caseSlug: v.optional(v.string()),
    title: v.string(), // as it was when set
    note: v.optional(v.string()),
    dueAt: v.optional(v.number()),
    archived: v.optional(v.boolean()),
    createdBy: v.id("users"),
    createdAt: v.number(),
  }).index("by_group", ["groupId", "createdAt"]),
};
