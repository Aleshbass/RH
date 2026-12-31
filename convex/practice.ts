/**
 * The signed-in person's practice (helpers/practiceScope.ts): their clinic, or their own practice
 * as an independent physio. The physio portal uses it to show the clinic tools (forms, letters,
 * packages, missed visits, HMO) under the right name.
 */
import { query } from "./helpers/spaceServer";
import { getPracticeOrNull, soloPatientIds } from "./helpers/practiceScope";

/** An independent physio's own patients, for pickers (clinics use clinics.getClinicPatients). */
export const listPracticePatients = query({
  args: {},
  handler: async (ctx) => {
    const practice = await getPracticeOrNull(ctx).catch(() => null);
    if (!practice || practice.kind !== "solo") return [];
    const rows = [];
    for (const id of (await soloPatientIds(ctx, practice.physioId!)).slice(0, 1000)) {
      const u = await ctx.db.get(id);
      if (u) rows.push({ _id: u._id, firstName: u.firstName, lastName: u.lastName, email: u.email, phoneNumber: u.phoneNumber });
    }
    return rows.sort((a, b) => `${a.firstName ?? ""} ${a.lastName ?? ""}`.localeCompare(`${b.firstName ?? ""} ${b.lastName ?? ""}`));
  },
});

export const getMyPractice = query({
  args: {},
  handler: async (ctx) => {
    const practice = await getPracticeOrNull(ctx).catch(() => null);
    if (!practice) return null;
    return {
      kind: practice.kind,
      name: practice.name,
      logoUrl: practice.logoUrl,
      phone: practice.phone,
      email: practice.email,
      address: practice.address,
      isAdmin: practice.isAdmin,
    };
  },
});
