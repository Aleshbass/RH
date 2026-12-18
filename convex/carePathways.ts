/**
 * Admin › Care pathways (Rehabify Care, build prompt P6): pathway versions, validation, and
 * publishing with a recorded clinical sign-off. A published version is frozen: its definition and
 * checksum never change (sessions pin the version they started on); changes mean a new version and
 * a new sign-off. The engine and format: lib/care/engine (docs/rehabify-care/06-engine.md).
 */
import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdmin } from "./helpers/partnerAccess";
import { logCareAudit } from "./helpers/careOrg";
import { pathwayChecksum, pathwayDefinitionSchema, validatePathway } from "../lib/care/engine";
import { MSK_LOW_BACK_PAIN_V0 } from "../lib/care/pathways/mskLowBackPainV0";
import { LIBRARY } from "./exerciseLibraryContent";

const exerciseIds = () => new Set(LIBRARY.map((e) => e.slug));

function check(definition: unknown) {
  const draft = validatePathway(definition, { exerciseIds: exerciseIds() });
  const publish = validatePathway(definition, { forPublish: true, exerciseIds: exerciseIds() });
  return {
    draftOk: draft.ok,
    publishOk: publish.ok,
    errors: draft.ok ? [] : draft.errors,
    publishErrors: publish.ok ? [] : publish.errors,
    warnings: draft.warnings,
  };
}

async function versionOrThrow(ctx: QueryCtx, versionId: Id<"pathwayVersions">) {
  const version = await ctx.db.get(versionId);
  if (!version) throw new ConvexError("Version not found.");
  return version;
}

/** Questions with a script whose current clip isn't approved (or was made for an older script). */
async function clipsNotApproved(ctx: QueryCtx, version: Doc<"pathwayVersions">): Promise<string[]> {
  const parsed = pathwayDefinitionSchema.safeParse(version.definition);
  if (!parsed.success) return ["(the pathway doesn't match the format)"];
  const def = parsed.data;
  const missing: string[] = [];
  for (const n of def.nodes) {
    if (!n.script) continue;
    const clips = await ctx.db
      .query("clips")
      .withIndex("by_version_node", (q) => q.eq("pathwayVersionId", version._id).eq("nodeId", n.id).eq("locale", def.meta.defaultLocale))
      .collect();
    const ok = clips.some((c) => c.status === "approved" && !c.isPlaceholder && c.scriptText.trim() === n.script!.trim());
    if (!ok) missing.push(n.id);
  }
  return missing;
}

const versionSummary = (v: Doc<"pathwayVersions">) => ({
  id: v._id,
  version: v.version,
  status: v.status,
  checksum: v.checksum ?? null,
  signoff: v.signoff ? { reviewerName: v.signoff.reviewerName, licenceBody: v.signoff.licenceBody, licenceNo: v.signoff.licenceNo, signedAt: v.signoff.signedAt } : null,
  publishedAt: v.publishedAt ?? null,
  createdAt: v.createdAt,
});

export const adminListPathways = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "carePathways:adminListPathways");
    const pathways = await ctx.db.query("pathways").take(100);
    const out = [];
    for (const p of pathways) {
      const versions = await ctx.db.query("pathwayVersions").withIndex("by_pathway", (q) => q.eq("pathwayId", p._id)).order("desc").take(50);
      out.push({ id: p._id, slug: p.slug, title: p.title, latestPublishedVersionId: p.latestPublishedVersionId ?? null, versions: versions.map(versionSummary) });
    }
    return out;
  },
});

/** One version: its definition (as JSON text for editing) and what validation says. */
export const adminGetVersion = query({
  args: { versionId: v.id("pathwayVersions") },
  handler: async (ctx, { versionId }) => {
    await requireAdmin(ctx, "carePathways:adminGetVersion");
    const version = await versionOrThrow(ctx, versionId);
    return { ...versionSummary(version), definitionJson: JSON.stringify(version.definition, null, 2), validation: check(version.definition) };
  },
});

/** Adds the seed low back pain pathway as a draft (once). NOT for real members until signed off. */
async function seedLowBackDraft(ctx: MutationCtx, adminId: Id<"users"> | undefined) {
  const now = Date.now();
  const def = MSK_LOW_BACK_PAIN_V0;
  let pathway = await ctx.db.query("pathways").withIndex("by_slug", (q) => q.eq("slug", def.meta.slug)).first();
  if (!pathway) {
    const id = await ctx.db.insert("pathways", { slug: def.meta.slug, title: def.meta.title, description: def.meta.intendedUse, createdAt: now, createdBy: adminId });
    pathway = (await ctx.db.get(id))!;
  }
  const existing = await ctx.db.query("pathwayVersions").withIndex("by_pathway", (q) => q.eq("pathwayId", pathway!._id)).collect();
  if (existing.some((x) => x.version === def.meta.version)) return { versionId: existing.find((x) => x.version === def.meta.version)!._id, created: false };
  const versionId = await ctx.db.insert("pathwayVersions", {
    pathwayId: pathway._id,
    version: def.meta.version,
    definition: def,
    status: "draft",
    createdAt: now,
    createdBy: adminId,
  });
  await logCareAudit(
    ctx,
    { actorUserId: adminId, actorKind: adminId ? "admin" : "system", action: "pathway_seeded", entity: "pathwayVersion", entityId: versionId },
    now
  );
  return { versionId, created: true };
}

export const adminSeedLowBackDraft = mutation({
  args: {},
  handler: async (ctx) => {
    const admin = (await requireAdmin(ctx, "carePathways:adminSeedLowBackDraft")).user;
    return seedLowBackDraft(ctx, admin._id);
  },
});

/**
 * The same, from the CLI (npx convex run carePathways:seedLowBackDraftInternal): the public demo
 * (/care/demo) runs on the newest pathway version, and the Playwright demo test needs one.
 * A draft only: it can't reach real members until it's signed off and published.
 */
export const seedLowBackDraftInternal = internalMutation({
  args: {},
  handler: async (ctx) => seedLowBackDraft(ctx, undefined),
});

/** Saves an edited draft. Published and retired versions can never change. */
export const adminSaveDraft = mutation({
  args: { versionId: v.id("pathwayVersions"), definitionJson: v.string() },
  handler: async (ctx, args) => {
    const admin = (await requireAdmin(ctx, "carePathways:adminSaveDraft")).user;
    const version = await versionOrThrow(ctx, args.versionId);
    if (version.status === "published" || version.status === "retired") throw new ConvexError("Published versions are frozen. Make a new version to change it.");
    let definition: unknown;
    try {
      definition = JSON.parse(args.definitionJson);
    } catch {
      throw new ConvexError("That isn't valid JSON.");
    }
    // Only a definition the format itself rejects is refused; other problems are reported, not blocking
    const parsed = pathwayDefinitionSchema.safeParse(definition);
    if (!parsed.success) {
      const issues = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "pathway"}: ${i.message}`);
      throw new ConvexError(`The pathway doesn't match the format: ${issues.join("; ")}`);
    }
    const version_ = (definition as { meta?: { version?: string } }).meta?.version ?? version.version;
    const now = Date.now();
    await ctx.db.patch(version._id, { definition, version: version_ });
    await logCareAudit(ctx, { actorUserId: admin._id, actorKind: "admin", action: "pathway_draft_saved", entity: "pathwayVersion", entityId: version._id }, now);
    return check(definition);
  },
});

/** A new draft copied from an existing version (the patch number goes up). */
export const adminNewVersion = mutation({
  args: { fromVersionId: v.id("pathwayVersions") },
  handler: async (ctx, args) => {
    const admin = (await requireAdmin(ctx, "carePathways:adminNewVersion")).user;
    const from = await versionOrThrow(ctx, args.fromVersionId);
    const [maj, min, patch] = from.version.split(".").map(Number);
    const next = `${maj}.${min}.${(patch || 0) + 1}`;
    const definition = JSON.parse(JSON.stringify(from.definition));
    if (definition?.meta) definition.meta.version = next;
    const now = Date.now();
    const versionId = await ctx.db.insert("pathwayVersions", { pathwayId: from.pathwayId, version: next, definition, status: "draft", createdAt: now, createdBy: admin._id });
    await logCareAudit(ctx, { actorUserId: admin._id, actorKind: "admin", action: "pathway_version_created", entity: "pathwayVersion", entityId: versionId, metadata: { from: from.version } }, now);
    return { versionId, version: next };
  },
});

/**
 * Publishes a draft: it must pass every publish check (no TODO_CLINICIAN left, exercises in the
 * library), and needs the reviewing clinician's name, licensing body and licence number. Freezes
 * the definition with its checksum and retires the previously published version.
 */
export const adminPublish = mutation({
  args: {
    versionId: v.id("pathwayVersions"),
    signoff: v.object({ reviewerName: v.string(), licenceBody: v.string(), licenceNo: v.string(), signedOn: v.string(), notes: v.optional(v.string()) }),
  },
  handler: async (ctx, args) => {
    const admin = (await requireAdmin(ctx, "carePathways:adminPublish")).user;
    const version = await versionOrThrow(ctx, args.versionId);
    if (version.status === "published") throw new ConvexError("This version is already published.");
    if (version.status === "retired") throw new ConvexError("Retired versions can't be published.");
    const s = args.signoff;
    if (!s.reviewerName.trim() || !s.licenceBody.trim() || !s.licenceNo.trim()) throw new ConvexError("Record the reviewing clinician's name, licensing body and licence number.");
    const signedAt = Date.parse(`${s.signedOn}T12:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.signedOn) || Number.isNaN(signedAt) || signedAt > Date.now() + 86_400_000) throw new ConvexError("Enter the sign-off date, e.g. 2027-01-15.");
    const result = validatePathway(version.definition, { forPublish: true, exerciseIds: exerciseIds() });
    if (!result.ok) throw new ConvexError(`Fix these first: ${result.errors.slice(0, 5).join(" ")}`);
    // Every question Joy speaks needs its clip approved in Clip Studio, for the script as it is now
    const unapproved = await clipsNotApproved(ctx, version);
    if (unapproved.length) throw new ConvexError(`Approve Joy's clip for every question first (Clip Studio): ${unapproved.slice(0, 6).join(", ")}${unapproved.length > 6 ? "…" : ""}.`);
    const checksum = await pathwayChecksum(version.definition);
    const now = Date.now();
    await ctx.db.patch(version._id, {
      status: "published",
      checksum,
      signoff: { reviewerName: s.reviewerName.trim(), licenceBody: s.licenceBody.trim(), licenceNo: s.licenceNo.trim(), signedAt, notes: s.notes?.trim() || undefined, recordedBy: admin._id },
      publishedAt: now,
      publishedBy: admin._id,
    });
    const others = await ctx.db.query("pathwayVersions").withIndex("by_pathway_status", (q) => q.eq("pathwayId", version.pathwayId).eq("status", "published")).collect();
    for (const o of others) if (o._id !== version._id) await ctx.db.patch(o._id, { status: "retired" });
    await ctx.db.patch(version.pathwayId, { latestPublishedVersionId: version._id });
    await logCareAudit(ctx, {
      actorUserId: admin._id,
      actorKind: "admin",
      action: "pathway_published",
      entity: "pathwayVersion",
      entityId: version._id,
      metadata: { version: version.version, checksum, reviewer: s.reviewerName.trim(), licenceBody: s.licenceBody.trim() },
    }, now);
    return { checksum };
  },
});
