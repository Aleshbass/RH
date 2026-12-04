/**
 * A bell + phone push to every admin, with a link into the admin console. For things a person has
 * to look at (a licence renewal to check, a data request, a security incident).
 */
import type { MutationCtx } from "../_generated/server";
import { insertNotification } from "./pushNotify";

export async function notifyAllAdmins(
  ctx: MutationCtx,
  alert: { title: string; body: string; link: string; type?: string; priority?: "urgent" | "high" | "medium" | "low" }
) {
  const admins = await ctx.db
    .query("users")
    .withIndex("by_role", (q) => q.eq("role", "admin"))
    .take(25);
  const now = Date.now();
  for (const admin of admins) {
    await insertNotification(ctx, {
      userId: admin._id,
      type: alert.type ?? "system_alert",
      priority: alert.priority ?? "medium",
      status: "pending",
      payload: { title: alert.title, body: alert.body, link: alert.link, data: { actionUrl: alert.link } },
      createdAt: now,
    });
  }
}
