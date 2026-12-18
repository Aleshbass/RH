import { describe, expect, it } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../convex/_generated/dataModel";
import { pathwayChecksum } from "../../lib/care/engine";
import { MSK_LOW_BACK_PAIN_V0 } from "../../lib/care/pathways/mskLowBackPainV0";
import { newTest, seedUser } from "./setup";

const pathways = anyApi.carePathways;
const signoff = { reviewerName: "Test Physio", licenceBody: "MRTB", licenceNo: "PT/1234", signedOn: "2026-12-17" };

/** The seed with every TODO_CLINICIAN marker "reviewed" (only for testing the publish flow). */
const reviewedJson = () => JSON.stringify(MSK_LOW_BACK_PAIN_V0).replace(/TODO_CLINICIAN[^"]*/g, "Reviewed in test");

/** Joy's clips, approved, for every scripted question of a version (as Clip Studio would leave them). */
async function approveAllClips(t: ReturnType<typeof newTest>, versionId: Id<"pathwayVersions">) {
  await t.run(async (ctx) => {
    const version = await ctx.db.get(versionId);
    const def = version!.definition as typeof MSK_LOW_BACK_PAIN_V0;
    const avatarId = await ctx.db.insert("avatars", { provider: "heygen", providerAvatarId: "look", voiceProvider: "elevenlabs", voiceId: "voice", personaName: "Joy", provenance: "ai_generated_fictional", disclosureText: "AI", active: true, createdAt: 0 });
    for (const n of def.nodes.filter((x) => x.script)) {
      await ctx.db.insert("clips", { pathwayVersionId: versionId, nodeId: n.id, locale: "en", scriptText: n.script!, scriptHash: `h-${n.id}`, status: "approved", provider: "heygen", avatarId, voiceId: "voice", aspect: "9:16", playbackUrl: "https://example.test/x.m3u8", createdAt: 0, updatedAt: 0 });
    }
  });
}

async function setup() {
  const t = newTest();
  await seedUser(t, "clerk_admin", { role: "admin" });
  await seedUser(t, "clerk_patient", { role: "patient" });
  const asAdmin = t.withIdentity({ subject: "clerk_admin" });
  const { versionId } = await asAdmin.mutation(pathways.adminSeedLowBackDraft, {});
  return { t, asAdmin, versionId: versionId as Id<"pathwayVersions"> };
}

describe("care pathways", () => {
  it("only admins can see or change pathways", async () => {
    const { t, versionId } = await setup();
    const asPatient = t.withIdentity({ subject: "clerk_patient" });
    await expect(asPatient.query(pathways.adminListPathways, {})).rejects.toThrow();
    await expect(asPatient.mutation(pathways.adminPublish, { versionId, signoff })).rejects.toThrow();
  });

  it("adds the seed draft once, and shows why it can't be published", async () => {
    const { asAdmin, versionId } = await setup();
    expect((await asAdmin.mutation(pathways.adminSeedLowBackDraft, {})).created).toBe(false);
    const v = await asAdmin.query(pathways.adminGetVersion, { versionId });
    expect(v).toMatchObject({ status: "draft", version: "0.1.0" });
    expect(v.validation.draftOk).toBe(true);
    expect(v.validation.publishOk).toBe(false);
    await expect(asAdmin.mutation(pathways.adminPublish, { versionId, signoff })).rejects.toThrow("TODO_CLINICIAN");
  });

  it("refuses a definition that doesn't match the format", async () => {
    const { asAdmin, versionId } = await setup();
    await expect(asAdmin.mutation(pathways.adminSaveDraft, { versionId, definitionJson: "{nope" })).rejects.toThrow("valid JSON");
    await expect(asAdmin.mutation(pathways.adminSaveDraft, { versionId, definitionJson: JSON.stringify({ meta: {} }) })).rejects.toThrow("format");
  });

  it("publishes with a sign-off, freezes the version with its checksum, and a new version retires the old", async () => {
    const { t, asAdmin, versionId } = await setup();
    const report = await asAdmin.mutation(pathways.adminSaveDraft, { versionId, definitionJson: reviewedJson() });
    expect(report.publishOk).toBe(true);
    await expect(asAdmin.mutation(pathways.adminPublish, { versionId, signoff: { ...signoff, licenceNo: " " } })).rejects.toThrow("licence number");
    await expect(asAdmin.mutation(pathways.adminPublish, { versionId, signoff: { ...signoff, signedOn: "yesterday" } })).rejects.toThrow("sign-off date");

    // Joy's clips must be approved first
    await expect(asAdmin.mutation(pathways.adminPublish, { versionId, signoff })).rejects.toThrow("Approve Joy's clip");
    await approveAllClips(t, versionId);
    const { checksum } = await asAdmin.mutation(pathways.adminPublish, { versionId, signoff });
    expect(checksum).toBe(await pathwayChecksum(JSON.parse(reviewedJson())));
    const published = await t.run((ctx) => ctx.db.get(versionId));
    expect(published).toMatchObject({ status: "published", checksum, signoff: { reviewerName: "Test Physio", licenceBody: "MRTB" } });
    const pathway = await t.run((ctx) => ctx.db.get(published!.pathwayId));
    expect(pathway?.latestPublishedVersionId).toBe(versionId);

    await expect(asAdmin.mutation(pathways.adminSaveDraft, { versionId, definitionJson: reviewedJson() })).rejects.toThrow("frozen");
    await expect(asAdmin.mutation(pathways.adminPublish, { versionId, signoff })).rejects.toThrow("already published");

    const next = await asAdmin.mutation(pathways.adminNewVersion, { fromVersionId: versionId });
    expect(next.version).toBe("0.1.1");
    await approveAllClips(t, next.versionId);
    await asAdmin.mutation(pathways.adminPublish, { versionId: next.versionId, signoff });
    expect((await t.run((ctx) => ctx.db.get(versionId)))?.status).toBe("retired");
    expect((await t.run((ctx) => ctx.db.get(published!.pathwayId)))?.latestPublishedVersionId).toBe(next.versionId);

    const audit = await t.run((ctx) => ctx.db.query("careAuditLogs").collect());
    expect(audit.filter((a) => a.action === "pathway_published")).toHaveLength(2);
  });
});
