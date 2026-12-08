/**
 * Stops real money moving from a demo account (convex/demo.ts): card set-up, payment links,
 * plan checkouts. For actions, which can't read the database directly.
 */
import { ConvexError } from "convex/values";
import { makeFunctionReference } from "convex/server";

const meRef = makeFunctionReference<"query", Record<string, never>, { isDemo: boolean } | null>("demo:me");

export const DEMO_PAYMENTS_OFF = "Payments are switched off in the demo. Use Record payment to show how a payment looks.";

export async function assertNotDemoCaller(ctx: { runQuery: (ref: typeof meRef, args: Record<string, never>) => Promise<{ isDemo: boolean } | null> }) {
  const me = await ctx.runQuery(meRef, {});
  if (me?.isDemo) throw new ConvexError(DEMO_PAYMENTS_OFF);
}
