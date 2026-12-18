/**
 * "New" tags (owner, 18 Dec 2026): every new feature shows a small "New" tag for 72 hours after it
 * goes live, then the tag disappears by itself. Give a nav item `newSince`, or put
 * <NewTag since="…" /> (components/common/NewTag.tsx) next to a new button or link, with the time it
 * went live (ISO, UTC). Nothing to clean up afterwards: old dates just stop showing.
 */
export const NEW_FEATURE_MS = 72 * 60 * 60 * 1000;

/**
 * Last week's admin features (released 8–10 Dec 2026): the owner asked on 18 Dec for them to be
 * tagged too, so they're easy to find. Their 72 hours run from then.
 */
export const LAST_WEEK_TAGGED_AT = "2026-12-18T01:45:00Z";

/** True from `since` until 72 hours later. A missing or unreadable date is never new. */
export function isNewFeature(since: string | undefined | null, now: number): boolean {
  if (!since) return false;
  const t = Date.parse(since);
  return Number.isFinite(t) && now >= t && now - t < NEW_FEATURE_MS;
}
