/**
 * Admin › AI usage (owner, 25 Dec 2026): what every AI feature uses, what it costs, who the heavy
 * users are and what's left with each provider.
 *
 * `record` is called for every AI call (helpers/aiMeter.ts; Joy reports hers through the signed
 * gateway) and adds to one row per day, feature and model, and one per day, person and feature.
 * Costs are estimates from list prices (helpers/aiFeatures.ts), not the providers' bills.
 *
 * Every hour `refresh` reads the balances, works out when each will run out (helpers/aiForecast.ts)
 * and alerts the team twice at most: when credit is nearly finished and when it has finished (email
 * to the team inboxes, bell and push for every admin, and a pop-up in the console).
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { action, internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getViewer, requireAdmin } from "./helpers/partnerAccess";
import { adminPatientPrivacy } from "./helpers/clinicPatientPrivacy";
import { notifyAllAdmins } from "./helpers/adminAlerts";
import { platformAdminEmails } from "./helpers/adminRecipients";
import { appLink } from "./helpers/appUrl";
import { isDemoEmail, isDemoUser } from "./helpers/demo";
import { averagePerDay, forecast, useFromReadings, type Forecast } from "./helpers/aiForecast";
import { AI_FEATURES, AI_KINDS, AI_PROVIDERS, aiCostUsd, aiDay, isAiFeature, isAiProvider, type AiKind, type AiProvider } from "./helpers/aiFeatures";

const DAY = 24 * 60 * 60 * 1000;
/** Rows older than this are deleted (a year's chart plus the year-before comparison's edge) */
const KEEP_DAYS = 760;
/** Convex reads are capped: past this many person rows the list says it isn't complete */
const MAX_PEOPLE_ROWS = 12_000;
/** The most accounts looked up to tell demo accounts from real people */
const MAX_PEOPLE_READ = 3000;

const callValidator = v.object({
  provider: v.string(),
  model: v.string(),
  kind: v.string(),
  calls: v.optional(v.number()),
  failed: v.optional(v.boolean()),
  outOfCredit: v.optional(v.boolean()),
  costUsd: v.optional(v.number()),
  inputTokens: v.optional(v.number()),
  cachedTokens: v.optional(v.number()),
  outputTokens: v.optional(v.number()),
  characters: v.optional(v.number()),
  seconds: v.optional(v.number()),
  searches: v.optional(v.number()),
});
type Call = typeof callValidator.type;

const amount = (n: unknown, max: number) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0);

type Counters = Pick<Doc<"aiUsageDaily">, "calls" | "failed" | "inputTokens" | "outputTokens" | "characters" | "seconds" | "searches" | "costUsd" | "unpriced">;
const COUNTERS = ["calls", "failed", "inputTokens", "outputTokens", "characters", "seconds", "searches", "costUsd", "unpriced"] as const;
const plus = (a: Counters, b: Counters) => Object.fromEntries(COUNTERS.map((k) => [k, a[k] + b[k]])) as Counters;
const zero = (): Counters => ({ calls: 0, failed: 0, inputTokens: 0, outputTokens: 0, characters: 0, seconds: 0, searches: 0, costUsd: 0, unpriced: 0 });

type Entry = { at: number; feature: string; person: string; userId?: Id<"users">; provider: string; model: string; kind: string; counters: Counters };

async function addUsage(ctx: MutationCtx, e: Entry) {
  const day = aiDay(e.at);
  const daily = await ctx.db
    .query("aiUsageDaily")
    .withIndex("by_day", (q) => q.eq("day", day).eq("feature", e.feature).eq("provider", e.provider).eq("model", e.model).eq("kind", e.kind))
    .unique();
  if (daily) await ctx.db.patch(daily._id, plus(daily, e.counters));
  else await ctx.db.insert("aiUsageDaily", { day, feature: e.feature, provider: e.provider, model: e.model, kind: e.kind, ...e.counters });

  const person = await ctx.db
    .query("aiUsagePeople")
    .withIndex("by_day", (q) => q.eq("day", day).eq("person", e.person).eq("feature", e.feature))
    .unique();
  if (person) await ctx.db.patch(person._id, { ...plus(person, e.counters), lastAt: Math.max(person.lastAt, e.at) });
  else await ctx.db.insert("aiUsagePeople", { day, person: e.person, userId: e.userId, feature: e.feature, lastAt: e.at, ...e.counters });
}

function countersFor(call: Call, at: number): Counters {
  const amounts = {
    inputTokens: Math.round(amount(call.inputTokens, 1e7)),
    cachedTokens: Math.round(amount(call.cachedTokens, 1e7)),
    outputTokens: Math.round(amount(call.outputTokens, 1e7)),
    characters: Math.round(amount(call.characters, 1e6)),
    seconds: Math.round(amount(call.seconds, 1e5) * 10) / 10,
    searches: Math.round(amount(call.searches, 1e3)),
  };
  const used = amounts.inputTokens + amounts.outputTokens + amounts.characters + amounts.seconds + amounts.searches > 0;
  const cost = call.costUsd !== undefined ? amount(call.costUsd, 1e4) : used ? aiCostUsd(call.provider, call.model, amounts, at) : 0;
  return {
    calls: call.calls === 0 ? 0 : 1,
    failed: call.failed ? 1 : 0,
    inputTokens: amounts.inputTokens,
    outputTokens: amounts.outputTokens,
    characters: amounts.characters,
    seconds: amounts.seconds,
    searches: amounts.searches,
    costUsd: cost ?? 0,
    unpriced: cost === null ? 1 : 0,
  };
}

const statusRow = (ctx: QueryCtx, provider: string) =>
  ctx.db.query("aiProviderStatus").withIndex("by_provider", (q) => q.eq("provider", provider)).unique();

/** Credit typed in by an admin goes down as we spend; "out of credit" is set and cleared by real calls. */
async function touchProvider(ctx: MutationCtx, call: Call, costUsd: number, at: number) {
  const row = await statusRow(ctx, call.provider);
  const patch: Partial<Doc<"aiProviderStatus">> = {};
  const refused = Boolean(call.outOfCredit && !row?.outOfCreditAt);
  if (refused) patch.outOfCreditAt = at;
  else if (!call.failed && row?.outOfCreditAt) patch.outOfCreditAt = undefined;
  if (costUsd > 0 && row?.enteredUsd !== undefined) patch.spentSinceUsd = (row.spentSinceUsd ?? 0) + costUsd;
  if (Object.keys(patch).length === 0) return;
  if (row) await ctx.db.patch(row._id, patch);
  else await ctx.db.insert("aiProviderStatus", { provider: call.provider, ...patch });
  // Finished, or working again: don't wait for the hourly check
  if (refused || "outOfCreditAt" in patch) await ctx.scheduler.runAfter(0, checkCreditRef, { provider: call.provider });
}

async function save(ctx: MutationCtx, feature: string, call: Call, who: { person: string; userId?: Id<"users"> }, at: number) {
  if (!isAiFeature(feature) || !isAiProvider(call.provider) || !AI_KINDS.includes(call.kind as AiKind)) return;
  const counters = countersFor(call, at);
  await addUsage(ctx, { at, feature, ...who, provider: call.provider, model: call.model.slice(0, 80), kind: call.kind, counters });
  await touchProvider(ctx, call, counters.costUsd, at);
}

const checkCreditRef = makeFunctionReference<"mutation", { provider?: string }, null>("aiUsage:checkCredit");

/** One AI call. The person is the one given, else whoever is signed in, else "system". */
export const record = internalMutation({
  args: { feature: v.string(), userId: v.optional(v.id("users")), call: callValidator },
  handler: async (ctx, args) => {
    const userId = args.userId ?? (await getViewer(ctx))?.user?._id;
    await save(ctx, args.feature, args.call, { person: userId ?? "system", userId }, Date.now());
    return null;
  },
});

/** A keyed, one-way code for a WhatsApp number that has no account: the number itself is never kept. */
async function visitorCode(phone: string): Promise<string> {
  const secret = process.env.CONVEX_JOY_GATEWAY_SECRET ?? "";
  if (!secret) return "wa:unknown";
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`ai-usage:${phone}`)));
  return `wa:${Array.from(sig.slice(0, 6), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

async function personForPhone(ctx: MutationCtx, phone: string): Promise<{ person: string; userId?: Id<"users"> }> {
  const linked = await ctx.db.query("users").withIndex("by_whatsapp_linked_phone", (q) => q.eq("whatsappLinkedPhone", phone)).first();
  const user = linked ?? (await ctx.db.query("users").withIndex("by_phone_number", (q) => q.eq("phoneNumber", phone)).first());
  return user ? { person: user._id, userId: user._id } : { person: await visitorCode(phone) };
}

/** What Joy used, in batches of up to 100 (joyGateway.aiUsageReport; signed). */
export const recordFromJoy = internalMutation({
  args: { items: v.array(v.any()) },
  handler: async (ctx, args) => {
    const now = Date.now();
    const people = new Map<string, { person: string; userId?: Id<"users"> }>();
    let saved = 0;
    for (const raw of args.items.slice(0, 100)) {
      const item = raw as Record<string, unknown>;
      const feature = String(item?.feature ?? "");
      if (!feature.startsWith("joy_")) continue;
      const phone = typeof item.phone === "string" && /^\+?\d{7,16}$/.test(item.phone) ? `+${item.phone.replace(/^\+/, "")}` : null;
      let who: { person: string; userId?: Id<"users"> } = { person: "system" };
      if (phone) {
        who = people.get(phone) ?? (await personForPhone(ctx, phone));
        people.set(phone, who);
      }
      const n = (key: string) => (typeof item[key] === "number" ? (item[key] as number) : undefined);
      // Queued while we were unreachable: count it on the day it happened, up to a week back
      const at = n("at");
      await save(
        ctx,
        feature,
        {
          provider: String(item.provider ?? ""),
          model: String(item.model ?? "unknown"),
          kind: String(item.kind ?? ""),
          failed: item.failed === true,
          outOfCredit: item.out_of_credit === true,
          inputTokens: n("input_tokens"),
          cachedTokens: n("cached_tokens"),
          outputTokens: n("output_tokens"),
          characters: n("characters"),
          seconds: n("seconds"),
        },
        who,
        at && at > now - 7 * DAY && at <= now ? at : now
      );
      saved += 1;
    }
    return { saved };
  },
});

// ── Admin page ───────────────────────────────────────────────────────────────

const daysArg = (n: number) => Math.min(365, Math.max(1, Math.round(n)));

/** Every day × feature × model in the period and the one before it (the page adds them up). */
export const adminOverview = query({
  args: { days: v.number() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "aiUsage:adminOverview");
    const days = daysArg(args.days);
    const now = Date.now();
    const from = aiDay(now - (days - 1) * DAY);
    const previousFrom = aiDay(now - (2 * days - 1) * DAY);
    const rows = await ctx.db.query("aiUsageDaily").withIndex("by_day", (q) => q.gte("day", previousFrom)).take(20_000);
    const first = await ctx.db.query("aiUsageDaily").withIndex("by_day").first();
    const rate = await ctx.db.query("exchangeRates").withIndex("by_currency", (q) => q.eq("currency", "USD")).first();
    return {
      from,
      to: aiDay(now),
      firstDay: first?.day ?? null,
      nairaPerUsd: rate && rate.rate > 0 ? 1 / rate.rate : null,
      capped: rows.length === 20_000,
      rows: rows.map(({ _id, _creationTime, ...row }) => row),
    };
  },
});

/** Who used it: heaviest first. Names follow the clinic's privacy choice (RH-P number instead). */
export const adminPeople = query({
  args: { days: v.number(), area: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "aiUsage:adminPeople");
    const from = aiDay(Date.now() - (daysArg(args.days) - 1) * DAY);
    const rows = await ctx.db.query("aiUsagePeople").withIndex("by_day", (q) => q.gte("day", from)).order("desc").take(MAX_PEOPLE_ROWS);
    type Person = { person: string; userId?: Id<"users">; lastAt: number; days: Set<string>; total: Counters; features: Map<string, Counters> };
    const people = new Map<string, Person>();
    for (const r of rows) {
      if (args.area && !featureInArea(r.feature, args.area)) continue;
      const p = people.get(r.person) ?? { person: r.person, userId: r.userId, lastAt: 0, days: new Set<string>(), total: zero(), features: new Map() };
      p.lastAt = Math.max(p.lastAt, r.lastAt);
      p.days.add(r.day);
      p.total = plus(p.total, r);
      p.features.set(r.feature, plus(p.features.get(r.feature) ?? zero(), r));
      people.set(r.person, p);
    }
    const everyone = [...people.values()];
    // Demo accounts (sales demo, Learn films, tests) are listed apart: they're nobody real (owner, 25 Dec 2026)
    const users = new Map<string, Doc<"users"> | null>();
    for (const p of everyone.slice(0, MAX_PEOPLE_READ)) if (p.userId) users.set(p.person, await ctx.db.get(p.userId));
    const isDemo = (p: Person) => {
      const user = users.get(p.person);
      return isDemoUser(user) || isDemoEmail(user?.email);
    };
    const demoPeople = everyone.filter(isDemo);
    const all = everyone.filter((p) => !isDemo(p));
    const tokens = (c: Counters) => c.inputTokens + c.outputTokens;
    // The top 40 by each measure, so the list is right whichever one the page sorts by
    const top = new Set<Person>();
    for (const group of [all, demoPeople]) {
      for (const by of [(c: Counters) => c.costUsd, tokens, (c: Counters) => c.calls]) {
        for (const p of [...group].sort((a, b) => by(b.total) - by(a.total)).slice(0, 40)) top.add(p);
      }
    }
    const privacy = adminPatientPrivacy(ctx);
    const list = [];
    for (const p of top) {
      const user = p.userId ? (users.get(p.person) ?? (await ctx.db.get(p.userId))) : null;
      list.push({
        person: p.person,
        name: p.person === "system" ? "Automatic work" : p.person.startsWith("wa:") ? `WhatsApp visitor ${p.person.slice(3, 9)}` : user ? await privacy.name(user, "No name") : "Deleted account",
        kind: p.person === "system" ? "system" : p.person.startsWith("wa:") ? "visitor" : "user",
        role: user?.role ?? null,
        demo: isDemoUser(user) || isDemoEmail(user?.email),
        rehabifyId: user?.patientNumber ?? null,
        userId: user?._id ?? null,
        lastAt: p.lastAt,
        activeDays: p.days.size,
        total: p.total,
        features: [...p.features].map(([feature, c]) => ({ feature, ...c })),
      });
    }
    const real = all.filter((p) => p.person !== "system");
    return {
      people: list,
      count: real.length,
      costUsd: real.reduce((n, p) => n + p.total.costUsd, 0),
      demo: { count: demoPeople.length, costUsd: demoPeople.reduce((n, p) => n + p.total.costUsd, 0) },
      capped: rows.length === MAX_PEOPLE_ROWS || everyone.length > MAX_PEOPLE_READ,
    };
  },
});

function featureInArea(feature: string, area: string) {
  return isAiFeature(feature) && AI_FEATURES[feature].area === area;
}

const keyFor = (provider: AiProvider): string | undefined => {
  switch (provider) {
    case "openai":
      return process.env.OPENAI_API_KEY?.trim();
    case "gemini":
      return process.env.GEMINI_API_KEY?.trim();
    case "elevenlabs":
      return process.env.ELEVENLABS_API_KEY?.trim();
    case "heygen":
      return process.env.HEYGEN_API_KEY?.trim();
    case "yarngpt":
      return process.env.YARNGPT_API_KEY?.trim();
    default:
      return undefined;
  }
};

const SHOWN: AiProvider[] = ["openai", "elevenlabs", "heygen", "yarngpt", "gemini"];

type Standing = {
  provider: AiProvider;
  row: Doc<"aiProviderStatus"> | null;
  /** "provider": they told us. "entered": typed in, less what we've spent since. Null: not known. */
  source: "provider" | "entered" | null;
  unit: "usd" | "credits" | null;
  left: number | null;
  limit: number | null;
  history: { day: string; left: number }[];
  forecast: Forecast;
};

/** One provider's balance and when it runs out, from the last readings and the last four weeks' use. */
async function standing(ctx: QueryCtx, provider: AiProvider, recent: Doc<"aiUsageDaily">[], now: number): Promise<Standing> {
  const row = await statusRow(ctx, provider);
  const reports = REPORTS.has(provider);
  const entered = row?.enteredUsd;
  const left = reports ? (row?.left ?? null) : entered !== undefined ? Math.max(0, entered - (row?.spentSinceUsd ?? 0)) : null;
  const unit = reports ? (row?.unit ?? null) : entered !== undefined ? ("usd" as const) : null;
  const limit = reports ? (row?.limit ?? null) : null;
  const history = await ctx.db
    .query("aiBalanceHistory")
    .withIndex("by_provider_day", (q) => q.eq("provider", provider).gte("day", aiDay(now - 60 * DAY)))
    .take(61);

  // What we counted ourselves: characters for a credit balance (one each), else the estimated cost
  const today = Date.parse(aiDay(now));
  const mine = recent.filter((r) => r.provider === provider);
  const daily = mine.map((r) => ({ daysAgo: Math.round((today - Date.parse(r.day)) / DAY), amount: unit === "credits" ? r.characters : r.costUsd }));
  const counting = daily.reduce((m, d) => Math.max(m, d.daysAgo + 1), 1);
  // Their own readings also see use outside Rehabify (a film made by hand), so the higher one counts
  const pace = (days: number) => Math.max(averagePerDay(daily, days, Math.max(counting, 7)), useFromReadings(history, now - days * DAY) ?? 0);
  return {
    provider,
    row,
    source: left === null ? null : reports ? "provider" : "entered",
    unit,
    left,
    limit,
    history: history.map((h) => ({ day: h.day, left: h.left })),
    forecast: forecast({ now, left, limit, unit, week: pace(7), month: pace(28), resetsAt: row?.resetsAt ?? null, refused: Boolean(row?.outOfCreditAt) }),
  };
}

const lastFourWeeks = (ctx: QueryCtx, now: number) =>
  ctx.db.query("aiUsageDaily").withIndex("by_day", (q) => q.gte("day", aiDay(now - 27 * DAY))).take(10_000);

/** What's left with each provider and when it runs out (never the keys). */
export const adminBalances = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "aiUsage:adminBalances");
    const now = Date.now();
    const recent = await lastFourWeeks(ctx, now);
    const providers = [];
    for (const provider of SHOWN) {
      const { row, ...s } = await standing(ctx, provider, recent, now);
      providers.push({
        ...s,
        label: AI_PROVIDERS[provider],
        configured: Boolean(keyFor(provider)) || recent.some((r) => r.provider === provider),
        canEnter: !REPORTS.has(provider),
        plan: row?.plan ?? null,
        resetsAt: row?.resetsAt ?? null,
        checkedAt: REPORTS.has(provider) ? (row?.checkedAt ?? null) : (row?.enteredAt ?? null),
        error: row?.error ?? null,
        outOfCreditAt: row?.outOfCreditAt ?? null,
      });
    }
    const contacts = (await ctx.db.query("outreachProviderStatus").take(10)).map((r) => ({
      provider: r.provider,
      ok: r.ok,
      resetDate: r.resetDate ?? null,
      checkedAt: r.checkedAt,
      pools: [
        { name: "credits", used: r.creditsUsed, available: r.creditsAvailable },
        { name: "searches", used: r.searchesUsed, available: r.searchesAvailable },
        { name: "email checks", used: r.verificationsUsed, available: r.verificationsAvailable },
      ].flatMap((p) => (p.available === undefined ? [] : [{ name: p.name, left: Math.max(0, p.available - (p.used ?? 0)), limit: p.available }])),
    }));
    return { providers, contacts };
  },
});

// ── Alerts: nearly finished, and finished ────────────────────────────────────

const PAGE = "/dashboard/admin/ai-usage";
const sendEmailRef = makeFunctionReference<
  "action",
  { to: string; subject: string; skipGreeting?: boolean; heading: string; paragraphs: string[]; buttonLabel?: string; buttonUrl?: string }
>("actions/emails/sendPatientCareEmail:sendPatientCareEmail");

/** What stops working without each provider, in the team's words */
const STOPS: Partial<Record<AiProvider, string>> = {
  openai: "Joy's replies, Rehabify Scribe, the Learn patients and tutor, the blog assistant and outreach searches",
  elevenlabs: "Joy's English voice notes, the Learn patients' voices and Care clip voices",
  heygen: "new Care clip videos",
  yarngpt: "Joy's Pidgin, Yoruba, Igbo and Hausa voice notes",
  gemini: "transcripts for YouTube lessons",
};

const amountText = (n: number, unit: Standing["unit"]) => (unit === "usd" ? `$${n.toFixed(2)}` : `${Math.round(n).toLocaleString("en-GB")} credits`);
const dateText = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Lagos" });

function alertWords(s: Standing) {
  const name = AI_PROVIDERS[s.provider];
  const f = s.forecast;
  const suggest = f.suggestUsd ? ` About $${f.suggestUsd} would last 30 days at the current pace.` : "";
  if (f.level === "empty") {
    return { title: `${name} credit has finished`, body: `Top it up now. Until then this may not work: ${STOPS[s.provider] ?? "features that use it"}.${suggest}` };
  }
  const when = f.runsOutAt !== null ? ` At the current pace it runs out around ${dateText(f.runsOutAt)}.` : "";
  return { title: `${name} credit is almost finished`, body: `${amountText(s.left ?? 0, s.unit)} left.${when}${suggest} It is used for ${STOPS[s.provider] ?? "AI features"}.` };
}

async function checkProvider(ctx: MutationCtx, provider: AiProvider, recent: Doc<"aiUsageDaily">[], now: number) {
  const s = await standing(ctx, provider, recent, now);
  if (!s.row) return;
  const day = aiDay(now);
  if (s.left !== null) {
    const seen = await ctx.db.query("aiBalanceHistory").withIndex("by_provider_day", (q) => q.eq("provider", provider).eq("day", day)).unique();
    if (seen) await ctx.db.patch(seen._id, { left: s.left, at: now });
    else await ctx.db.insert("aiBalanceHistory", { provider, day, left: s.left, at: now });
  }
  const level = s.forecast.level;
  const sent = s.row.alertLevel;
  if (level === "ok" || level === "unknown") {
    if (sent) await ctx.db.patch(s.row._id, { alertLevel: undefined, alertAt: undefined });
    return;
  }
  // Once when it's low, once when it's gone; never again until there is credit
  if (sent === level || sent === "empty") return;
  await ctx.db.patch(s.row._id, { alertLevel: level, alertAt: now });
  const { title, body } = alertWords(s);
  await notifyAllAdmins(ctx, { title, body, link: PAGE, priority: level === "empty" ? "urgent" : "high" });
  for (const to of platformAdminEmails()) {
    await ctx.scheduler.runAfter(0, sendEmailRef, {
      to,
      subject: title,
      skipGreeting: true,
      heading: title,
      paragraphs: [body],
      buttonLabel: "Open AI usage",
      buttonUrl: appLink(PAGE),
    });
  }
}

export const checkCredit = internalMutation({
  args: { provider: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const now = Date.now();
    const recent = await lastFourWeeks(ctx, now);
    for (const provider of SHOWN) if (!args.provider || args.provider === provider) await checkProvider(ctx, provider, recent, now);
    return null;
  },
});

/** The pop-up on every admin page while a provider is low or out (AiCreditAlert.tsx). */
export const adminCreditAlerts = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "aiUsage:adminCreditAlerts");
    const now = Date.now();
    const rows: AiProvider[] = [];
    for (const provider of SHOWN) {
      const row = await statusRow(ctx, provider);
      if (row?.alertLevel && row.alertAt) rows.push(provider);
    }
    if (rows.length === 0) return [];
    const recent = await lastFourWeeks(ctx, now);
    const alerts = [];
    for (const provider of rows) {
      const s = await standing(ctx, provider, recent, now);
      if (s.forecast.level !== "low" && s.forecast.level !== "empty") continue;
      alerts.push({ provider, label: AI_PROVIDERS[provider], level: s.forecast.level, at: s.row!.alertAt!, ...alertWords(s) });
    }
    return alerts;
  },
});

/** OpenAI, Google and YarnGPT don't say what's left: an admin types the credit from their billing page. */
export const adminSetCredit = mutation({
  args: { provider: v.string(), usd: v.union(v.number(), v.null()) },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx, "aiUsage:adminSetCredit");
    if (!isAiProvider(args.provider) || REPORTS.has(args.provider)) throw new ConvexError("This provider's credit can't be typed in.");
    if (args.usd !== null && (!Number.isFinite(args.usd) || args.usd < 0 || args.usd > 1_000_000)) throw new ConvexError("Enter an amount in US dollars.");
    const row = await statusRow(ctx, args.provider);
    const patch =
      args.usd === null
        ? { enteredUsd: undefined, enteredAt: undefined, enteredBy: undefined, spentSinceUsd: undefined }
        : { enteredUsd: args.usd, enteredAt: Date.now(), enteredBy: admin.user._id, spentSinceUsd: 0, ...(args.usd > 0 ? { outOfCreditAt: undefined } : {}) };
    if (row) await ctx.db.patch(row._id, patch);
    else await ctx.db.insert("aiProviderStatus", { provider: args.provider, ...patch });
    await ctx.scheduler.runAfter(0, checkCreditRef, { provider: args.provider });
    return null;
  },
});

// ── Asking the providers what's left ─────────────────────────────────────────

/** The providers that say what's left on a normal key (their account pages cost nothing to read). */
const REPORTS = new Set<AiProvider>(["elevenlabs", "heygen"]);

type Balance = { unit: "usd" | "credits"; left: number; limit?: number; plan?: string; resetsAt?: number };
const saveBalanceRef = makeFunctionReference<"mutation", { provider: string; balance?: Balance; error?: string }, null>("aiUsage:saveBalance");
const refreshGateRef = makeFunctionReference<"query", Record<string, never>, { recent: boolean }>("aiUsage:refreshGate");

export const saveBalance = internalMutation({
  args: {
    provider: v.string(),
    balance: v.optional(
      v.object({ unit: v.union(v.literal("usd"), v.literal("credits")), left: v.number(), limit: v.optional(v.number()), plan: v.optional(v.string()), resetsAt: v.optional(v.number()) })
    ),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const row = await statusRow(ctx, args.provider);
    const b = args.balance;
    // A failed check keeps the last known figure and says when it's from
    const patch = b
      ? { unit: b.unit, left: b.left, limit: b.limit, plan: b.plan, resetsAt: b.resetsAt, checkedAt: Date.now(), error: undefined, ...(b.left > 0 ? { outOfCreditAt: undefined } : {}) }
      : { error: args.error };
    if (row) await ctx.db.patch(row._id, patch);
    else await ctx.db.insert("aiProviderStatus", { provider: args.provider, ...patch });
    return null;
  },
});

export const refreshGate = internalQuery({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "aiUsage:adminRefreshBalances");
    const rows = await Promise.all([...REPORTS].map((p) => statusRow(ctx, p)));
    return { recent: rows.every((r) => r?.checkedAt !== undefined && !r.error && Date.now() - r.checkedAt < 60_000) };
  },
});

async function getJson(url: string, headers: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? "The key was refused." : `They answered with an error (HTTP ${res.status}).`);
  return (await res.json()) as Record<string, unknown>;
}

const finite = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : undefined);

async function readBalance(provider: AiProvider, key: string): Promise<Balance> {
  if (provider === "elevenlabs") {
    const s = await getJson("https://api.elevenlabs.io/v1/user/subscription", { "xi-api-key": key });
    const limit = finite(s.character_limit);
    const used = finite(s.character_count);
    if (limit === undefined || used === undefined) throw new Error("Their answer had no balance in it.");
    const reset = finite(s.next_character_count_reset_unix);
    return { unit: "credits", left: Math.max(0, limit - used), limit, plan: typeof s.tier === "string" ? s.tier : undefined, resetsAt: reset ? reset * 1000 : undefined };
  }
  const me = (await getJson("https://api.heygen.com/v3/users/me", { "X-Api-Key": key })).data as { wallet?: { remaining_balance?: unknown } } | undefined;
  const left = finite(me?.wallet?.remaining_balance);
  if (left === undefined) throw new Error("Their answer had no balance in it.");
  return { unit: "usd", left };
}

async function refreshAll(ctx: ActionCtx) {
  await Promise.all(
    [...REPORTS].map(async (provider) => {
      const key = keyFor(provider);
      if (!key) return;
      try {
        await ctx.runMutation(saveBalanceRef, { provider, balance: await readBalance(provider, key) });
      } catch (err) {
        const message = err instanceof Error && /^(The key|They answered|Their answer)/.test(err.message) ? err.message : "We couldn't reach them.";
        await ctx.runMutation(saveBalanceRef, { provider, error: message });
      }
    })
  );
  await ctx.runMutation(checkCreditRef, {});
}

/** Refresh button (and when the page opens): at most once a minute. */
export const adminRefreshBalances = action({
  args: {},
  handler: async (ctx): Promise<null> => {
    const { recent } = await ctx.runQuery(refreshGateRef, {});
    if (!recent) await refreshAll(ctx);
    return null;
  },
});

const pruneRef = makeFunctionReference<"mutation", Record<string, never>, null>("aiUsage:prune");

/** Every hour (convex/crons.ts): what's left with each provider, alerts when it's low, old rows deleted. */
export const refresh = internalAction({
  args: {},
  handler: async (ctx) => {
    await refreshAll(ctx);
    await ctx.runMutation(pruneRef, {});
    return null;
  },
});

export const prune = internalMutation({
  args: {},
  handler: async (ctx) => {
    const before = aiDay(Date.now() - KEEP_DAYS * DAY);
    for (const table of ["aiUsageDaily", "aiUsagePeople"] as const) {
      for (const row of await ctx.db.query(table).withIndex("by_day", (q) => q.lt("day", before)).take(500)) await ctx.db.delete(row._id);
    }
    return null;
  },
});

// ── Learn's usage from before the meter ──────────────────────────────────────

/**
 * Learn kept its own counts on each attempt from late November 2026: this copies them in once, so the
 * charts don't start from nothing. The model was OpenAI's gpt-5-mini then; voices were ElevenLabs.
 *   npx convex run --prod aiUsage:backfillLearn '{"before": <ms the meter went live>, "dryRun": true}'
 */
export const backfillLearn = internalMutation({
  args: { before: v.number(), dryRun: v.boolean() },
  handler: async (ctx, args) => {
    const DONE = "backfill:learn";
    if (!args.dryRun && (await statusRow(ctx, DONE))) throw new ConvexError("Already done.");
    const total = { attempts: 0, exams: 0, chats: 0, costUsd: 0 };
    const add = async (at: number, userId: Id<"users">, feature: string, kind: AiKind, provider: AiProvider, model: string, calls: number, amounts: Partial<Counters>) => {
      const counters: Counters = { ...zero(), ...amounts, calls };
      if (COUNTERS.every((k) => counters[k] === 0)) return;
      const cost = aiCostUsd(provider, model, amounts, at);
      counters.costUsd = cost ?? 0;
      counters.unpriced = cost === null ? calls : 0;
      total.costUsd += counters.costUsd;
      if (!args.dryRun) await addUsage(ctx, { at, feature, person: userId, userId, provider, model, kind, counters });
    };
    for (const a of await ctx.db.query("learnSimAttempts").order("desc").take(3000)) {
      if (!a.aiUsage || a.startedAt >= args.before) continue;
      total.attempts += 1;
      const u = a.aiUsage;
      await add(a.startedAt, a.userId, "learn_patient", "text", "openai", "gpt-5-mini", u.llmCalls, { inputTokens: u.inputTokens, outputTokens: u.outputTokens });
      // How many clips were spoken or heard wasn't kept: each counts as one call
      if (u.ttsChars) await add(a.startedAt, a.userId, "learn_voice", "speak", "elevenlabs", "eleven_multilingual_v2", 1, { characters: u.ttsChars });
      if (u.sttSeconds) await add(a.startedAt, a.userId, "learn_voice", "listen", "openai", "gpt-4o-transcribe", 1, { seconds: Math.round(u.sttSeconds * 10) / 10 });
    }
    for (const a of await ctx.db.query("learnQuizAttempts").order("desc").take(3000)) {
      if (!a.aiUsage || a.startedAt >= args.before) continue;
      total.exams += 1;
      await add(a.startedAt, a.userId, "learn_marking", "text", "openai", "gpt-5-mini", a.aiUsage.calls, { inputTokens: a.aiUsage.input, outputTokens: a.aiUsage.output });
    }
    for (const c of await ctx.db.query("learnTutorChats").order("desc").take(3000)) {
      if (c._creationTime >= args.before) continue;
      total.chats += 1;
      await add(Math.min(c.updatedAt, args.before), c.userId, "learn_tutor", "text", "openai", "gpt-5-mini", c.calls, { inputTokens: c.inputTokens, outputTokens: c.outputTokens });
    }
    if (!args.dryRun) await ctx.db.insert("aiProviderStatus", { provider: DONE, checkedAt: Date.now() });
    return total;
  },
});
