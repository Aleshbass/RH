/**
 * The signed-in person's practice (helpers/practiceScope.ts): their clinic, or their own practice
 * as an independent physio. The physio portal uses it to show the clinic tools (forms, letters,
 * packages, missed visits, HMO) under the right name.
 */
import { query } from "./_generated/server";
import { getPracticeOrNull } from "./helpers/practiceScope";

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
