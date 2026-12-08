/**
 * Find a Physio filters (marketplace/search.searchPhysiotherapists), kept pure for tests.
 * Availability is read from the physio's weekly working hours, not from free times this week.
 */
type WeeklyHours = { dayOfWeek: number; isAvailable: boolean; slots: { start: string; end: string }[] }[];

export const AVAILABILITY_FILTERS = ["morning", "evening", "weekend"] as const;

/** Do these weekly hours include mornings (before 12:00), evenings (after 17:00) or weekends? */
export function fitsAvailability(weeklyHours: WeeklyHours | undefined, want: string | undefined): boolean {
  if (!want || !(AVAILABILITY_FILTERS as readonly string[]).includes(want)) return true;
  const open = (weeklyHours ?? []).filter((d) => d.isAvailable && d.slots.length > 0);
  if (want === "weekend") return open.some((d) => d.dayOfWeek === 0 || d.dayOfWeek === 6);
  const slots = open.flatMap((d) => d.slots);
  if (want === "morning") return slots.some((s) => s.start < "12:00");
  return slots.some((s) => s.end > "17:00");
}

/** Lists the language, case and spacing ignored ("Yoruba" matches "yoruba (fluent)"). */
export function speaks(spoken: string[] | undefined, language: string | undefined): boolean {
  const wanted = (language ?? "").trim().toLowerCase();
  if (!wanted) return true;
  return (spoken ?? []).some((item) => item.trim().toLowerCase().includes(wanted));
}

/** Languages physios list, tidied ("yoruba " → "Yoruba"), A–Z, for the filter. */
export function languageOptions(lists: (string[] | undefined)[]): string[] {
  const seen = new Map<string, string>();
  for (const list of lists) {
    for (const raw of list ?? []) {
      const name = raw.trim().replace(/\s+/g, " ");
      if (name.length < 2 || name.length > 30) continue;
      const key = name.toLowerCase();
      if (!seen.has(key)) seen.set(key, name[0].toUpperCase() + name.slice(1));
    }
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}
