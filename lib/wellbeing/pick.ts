/**
 * Joy Wellbeing: who a segment holds, and which approved content suits a person (pure functions,
 * tested in scripts/wellbeing.test.ts). Content is only ever chosen from items a clinician signed
 * off; Joy never writes health advice of its own.
 */

export type ProfileFacts = {
  audience?: string;
  status?: string;
  city?: string;
  state?: string;
  country?: string;
  dayPattern?: string;
  workSetting?: string;
  activityLevel?: string;
  goals?: string[];
  supportTypes?: string[];
};

export type SegmentRules = {
  audience?: string[];
  status?: string[];
  cities?: string[];
  states?: string[];
  countries?: string[];
  dayPattern?: string[];
  workSetting?: string[];
  activityLevel?: string[];
  goals?: string[];
  supportTypes?: string[];
};

const norm = (s: string | undefined) => (s ?? "").trim().toLowerCase();

/** Every rule that is set must match (lists inside a rule are "any of"). An empty rule set matches everyone. */
export function segmentMatches(rules: SegmentRules | null | undefined, p: ProfileFacts): boolean {
  if (!rules) return true;
  const one = (list: string[] | undefined, value: string | undefined) =>
    !list || list.length === 0 || list.map(norm).includes(norm(value));
  const any = (list: string[] | undefined, values: string[] | undefined) =>
    !list || list.length === 0 || (values ?? []).some((v) => list.map(norm).includes(norm(v)));
  return (
    one(rules.audience, p.audience) &&
    one(rules.status, p.status) &&
    one(rules.cities, p.city) &&
    one(rules.states, p.state) &&
    one(rules.countries, p.country) &&
    one(rules.dayPattern, p.dayPattern) &&
    one(rules.workSetting, p.workSetting) &&
    one(rules.activityLevel, p.activityLevel) &&
    any(rules.goals, p.goals) &&
    any(rules.supportTypes, p.supportTypes)
  );
}

/** Content topics each choice of support covers. */
export const TOPICS_FOR_SUPPORT: Record<string, string[]> = {
  movement: ["movement", "sitting", "posture", "general"],
  hydration: ["hydration"],
  sleep: ["sleep", "stress"],
  checkins: ["checkin"],
  heat: ["heat"],
  weather: ["weather"],
};

export type ContentFacts = {
  id: string;
  topic: string;
  tags?: string[];
  contraindications?: string[];
  status: string;
  version: number;
  signedOffVersion?: number;
};

/** Signed off at its current version and not retired. */
export function contentLive(c: Pick<ContentFacts, "status" | "version" | "signedOffVersion">): boolean {
  return c.status === "approved" && c.signedOffVersion === c.version;
}

/** Whether a piece of content fits this person (topic chosen, tags fit, nothing ruled out by screening). */
export function contentFits(c: ContentFacts, p: ProfileFacts, restrictTags: string[] = []): boolean {
  if (!contentLive(c)) return false;
  const topics = new Set((p.supportTypes ?? []).flatMap((s) => TOPICS_FOR_SUPPORT[s] ?? []));
  if (!topics.has(c.topic)) return false;
  if ((c.contraindications ?? []).some((t) => restrictTags.includes(t))) return false;
  const tags = c.tags ?? [];
  if (tags.length === 0) return true;
  const mine = [p.dayPattern, p.workSetting, p.activityLevel, ...(p.goals ?? [])].filter(Boolean) as string[];
  // A tagged item is for people with at least one of its tags (if we know nothing, it still fits)
  return mine.length === 0 || tags.some((t) => mine.includes(t));
}

/**
 * The next item: fitting, not sent to them in the last `recentIds`, preferring topics they have
 * heard least about lately. Deterministic for a given seed (tests).
 */
export function pickContent<T extends ContentFacts>(
  items: T[],
  p: ProfileFacts,
  opts: { recentIds: string[]; recentTopics: string[]; restrictTags?: string[]; seed: number; excludeTopics?: string[] }
): T | null {
  const fits = items.filter(
    (c) => contentFits(c, p, opts.restrictTags) && !opts.recentIds.includes(c.id) && !(opts.excludeTopics ?? []).includes(c.topic)
  );
  if (fits.length === 0) return null;
  const heard = (topic: string) => opts.recentTopics.filter((t) => t === topic).length;
  const least = Math.min(...fits.map((c) => heard(c.topic)));
  const pool = fits.filter((c) => heard(c.topic) === least);
  return pool[Math.abs(opts.seed) % pool.length];
}

/** "{name}" and "{city}" filled in; leftovers removed. */
export function fillText(text: string, facts: { name?: string | null; city?: string | null }): string {
  return text
    .replace(/\{name\}/g, facts.name?.trim() || "there")
    .replace(/\{city\}/g, facts.city?.trim() || "your area")
    .replace(/\{[a-z_]+\}/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

/** Small stable number from a string (picking among equals without Math.random in a mutation). */
export function seedFrom(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
