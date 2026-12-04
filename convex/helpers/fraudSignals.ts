/**
 * Spotting possible fraud as it happens (fraudFlags.ts shows the flags to admins). Kept apart so
 * chat.ts can call it without importing the admin module.
 */
import type { MutationCtx } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import { isRehabifyCare } from "../rehabifyFollowUps";

// Asking a Rehabify patient to pay the physio directly, or to take care off the platform
const OFF_PLATFORM = [
  /pay (me|to me) (directly|direct)/i,
  /(send|transfer|pay) (it |the money |money )?(to|into) my (account|bank|number|acct)/i,
  /\bmy (account|acct|bank)( number| no\.?| details)\b/i,
  /\b(outside|off) (the )?(app|platform|rehabify)\b/i,
  /\b(don'?t|do not|no need to) (pay|book) (through|on|via|with) (the app|rehabify|the platform)\b/i,
  /\bcash (only|is fine|instead)\b/i,
  /\b\d{10}\b[\s\S]{0,40}\b(gtb|gt bank|access|zenith|uba|first bank|opay|palmpay|moniepoint|kuda|wema|fidelity|sterling|union|fcmb|stanbic|polaris|ecobank)\b/i,
  /\b(gtb|gt bank|access|zenith|uba|first bank|opay|palmpay|moniepoint|kuda|wema|fidelity|sterling|union|fcmb|stanbic|polaris|ecobank)\b[\s\S]{0,40}\b\d{10}\b/i,
];

/** A physio's message to a Rehabify patient that looks like moving payment off Rehabify: flagged. */
export async function checkMessageForOffPlatform(
  ctx: MutationCtx,
  sender: Doc<"users">,
  receiver: Doc<"users">,
  content: string,
  messageId: string
) {
  if (sender.role !== "physiotherapist" || receiver.role !== "patient") return;
  if (!content || !OFF_PLATFORM.some((re) => re.test(content))) return;
  // Only Rehabify's own patients pay through Rehabify; a physio's own patients pay them directly
  if (!(await isRehabifyCare(ctx, receiver._id, sender._id))) return;
  await ctx.db.insert("fraudFlags", {
    kind: "off_platform_message",
    subjectUserId: sender._id,
    otherUserId: receiver._id,
    refId: messageId,
    excerpt: content.slice(0, 300),
    status: "open",
    createdAt: Date.now(),
  });
}
