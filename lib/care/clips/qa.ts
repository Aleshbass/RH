/**
 * What a reviewer checks before approving a clip (docs/rehabify-care/04-avatar-voice-scripts.md A5).
 * Every box must be ticked to approve; rejecting needs a reason.
 */
export const QA_CHECKS = [
  { id: "words", label: "The words match the approved script exactly, and so do the captions" },
  { id: "lipsync", label: "Lip-sync holds, especially on “Rehabify”, “physiotherapist” and numbers" },
  { id: "pronunciation", label: "Every word is pronounced right" },
  { id: "clinical", label: "Nothing clinical beyond the signed-off wording" },
  { id: "disclosure", label: "The intro says the AI disclosure line word for word (or this isn't the intro)" },
  { id: "tone", label: "Calm and kind, nothing salesy" },
  { id: "length", label: "Under about fifteen seconds" },
  { id: "framing", label: "Joy's face stays in the top part of the frame, clear of the question panel" },
  { id: "muted", label: "Makes sense with the sound off (the on-screen question carries the meaning)" },
  { id: "no_member_data", label: "No member data anywhere: audio, captions or file names" },
] as const;

export type QaCheckId = (typeof QA_CHECKS)[number]["id"];

export const REJECT_REASONS = ["Wrong words", "Lip-sync", "Pronunciation", "Clinical wording", "Framing", "Tone", "Other"] as const;

export function allChecksTicked(ticked: string[]): boolean {
  return QA_CHECKS.every((c) => ticked.includes(c.id));
}
