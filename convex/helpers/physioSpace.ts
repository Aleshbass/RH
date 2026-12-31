/**
 * One login, two spaces (owner, 31 Dec 2026). A physiotherapist on a clinic's team can also run a
 * private practice from the same account. They work in one space at a time:
 *
 * - "clinic": the clinic's patients, under the clinic's rules, as before.
 * - "own" ("My practice"): only their private patients. Here they're treated exactly like an
 *   independent physio with no clinic, so every rule for independents applies unchanged.
 *
 * What keeps the two apart is `guardSpaces`, applied to every function built with
 * helpers/spaceServer.ts. It works on the database a function sees, not on each screen:
 * - the physio can't read a record of the space they're not in;
 * - in "own", their account reads as having no clinic, so new records are private;
 * - their clinic (owner, front desk, colleagues) can't read their private records.
 * Everyone else gets the database untouched.
 *
 * A record belongs to the clinic when it carries `clinicId`. The clinic is told that a clinician has
 * a private practice, can't block it, and never sees inside it (owner decision). It sees those hours
 * as busy: double-booking checks use `unguarded(ctx)` and only ever return times.
 */
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { DataModel, Doc, Id, TableNames } from "../_generated/dataModel";

type Ctx = QueryCtx | MutationCtx;
type User = Doc<"users">;
export type SpaceName = "clinic" | "own";
const RAW = Symbol("unguarded");
type AnyRow = Record<string, unknown> & { _id: string; _creationTime: number };

/** A clinic clinician whose private practice is open (Settings › How you work). */
export function hasOwnPractice(user: User | null | undefined): boolean {
  return Boolean(user && user.role === "physiotherapist" && user.clinicId && user.ownPractice?.status === "on");
}

/** The space they're working in now. Always "clinic" for a clinic physio without a private practice. */
export function currentSpace(user: User): SpaceName {
  if (user.role !== "physiotherapist" || !user.clinicId) return "own";
  return hasOwnPractice(user) && user.practiceSpace === "own" ? "own" : "clinic";
}

/**
 * Whether the clinic's plan covers this physio's work here. In a signed-in call the open space has
 * already decided what the profile says; in jobs and patients' own calls, a private practice pays
 * its own way.
 */
export function coveredByClinic(ctx: Ctx, user: User | null, profile: Pick<Doc<"physiotherapistProfiles">, "clinicId"> | null | undefined): boolean {
  if (!profile?.clinicId) return false;
  return RAW in ctx || !hasOwnPractice(user);
}

/** The physio as they are in their private practice, for calls where a patient (or nobody) is signed in. */
export function asPrivatePractice(physio: User): User {
  return { ...physio, clinicId: undefined, clinicRoleId: undefined, status: undefined };
}

/** Records are kept apart from the moment the practice first opened, and stay apart if it's closed. */
function keepsApart(user: User | null | undefined): boolean {
  return Boolean(user && user.role === "physiotherapist" && user.clinicId && user.ownPractice?.since);
}

/**
 * The clinic a physio acts for with this patient when it's not the physio who is acting (the patient
 * books, a message goes out, a job runs): the care relationship decides, not which space is open.
 */
export async function clinicForPair(ctx: Ctx, physio: User, patientId: Id<"users">): Promise<Id<"clinics"> | undefined> {
  if (!physio.clinicId) return undefined;
  if (!hasOwnPractice(physio)) return physio.clinicId;
  const { clinic } = await linksOf(ctx, physio._id, patientId);
  return clinic ? physio.clinicId : undefined;
}

async function linksOf(ctx: Ctx, physioId: Id<"users">, patientId: Id<"users">) {
  const rows = await ctx.db
    .query("patientPhysiotherapistRelationships")
    .withIndex("by_patient_and_physiotherapist", (q) => q.eq("patientId", patientId).eq("physiotherapistId", physioId))
    .collect();
  // While one is active, an ended link of the other kind doesn't count
  const live = rows.some((r) => r.status === "active") ? rows.filter((r) => r.status === "active") : rows;
  return { clinic: live.some((r) => r.clinicId), own: live.some((r) => !r.clinicId), anyClinic: rows.some((r) => r.clinicId), anyOwn: rows.some((r) => !r.clinicId) };
}

// ─────────────────────────────────────────────────────────────────────────────
// The guard
// ─────────────────────────────────────────────────────────────────────────────

/** Tables whose rows carry `clinicId` when they're the clinic's, and the field naming the physio. */
const TAGGED = {
  patientPhysiotherapistRelationships: "physiotherapistId",
  appointments: "physiotherapistId",
  recurringSeries: "physiotherapistId",
  sessionLogs: "physiotherapistId",
  careEpisodes: "physiotherapistId",
  treatmentPlans: "physiotherapistId",
  invoices: "physiotherapistId",
  assessments: "physiotherapistId",
  exercisePrograms: "createdBy",
  patientInvitations: "physiotherapistId",
  careMoments: "physiotherapistId",
  visitPaymentCheckIns: "physiotherapistId",
  scribeSessions: "physiotherapistId",
  patientJoinLinks: "physioId",
} as const satisfies Partial<Record<TableNames, string>>;

/** Tables without `clinicId`: the visit they're about decides, or else the patient's care link. */
const BY_PATIENT = [
  "visitNoteDrafts",
  "patientCheckIns",
  "progressReports",
  "treatmentProgress",
  "exerciseCompletions",
  "careSignals",
  "sessionConcerns",
  "patientFeedback",
  "videoCalls",
] as const satisfies readonly TableNames[];

const GUARDED = new Set<string>([...Object.keys(TAGGED), ...BY_PATIENT, "conversations", "messages", "users", "physiotherapistProfiles"]);

type Viewer = {
  /** The signed-in physio with both spaces, and the one they're in */
  me: User | null;
  space: SpaceName;
  /** Clinicians of the viewer's clinic who have (or had) a private practice, the viewer excluded */
  others: Map<string, User>;
};

class Guard {
  private links = new Map<string, ReturnType<typeof linksOf>>();
  private conversations = new Map<string, Promise<boolean>>();
  constructor(
    private ctx: Ctx,
    private viewer: Viewer
  ) {}

  private linksFor(physioId: string, patientId: string) {
    const key = `${physioId}:${patientId}`;
    let found = this.links.get(key);
    if (!found) {
      found = linksOf(this.ctx, physioId as Id<"users">, patientId as Id<"users">);
      this.links.set(key, found);
    }
    return found;
  }

  /** Which space a record of `physio` belongs to; "both" when it can't be told apart (they see the patient in both). */
  private async spaceOf(table: string, row: AnyRow, physio: User): Promise<SpaceName | "both"> {
    if (row.clinicId) return "clinic";
    if (table === "patientPhysiotherapistRelationships" || table === "patientInvitations" || table === "patientJoinLinks") return "own";
    const patientId = typeof row.patientId === "string" ? row.patientId : null;
    if (table in TAGGED) {
      // Untagged since the practice opened: private. Older clinic records can also lack the tag.
      if (!patientId || row._creationTime >= (physio.ownPractice?.since ?? 0)) return "own";
      const links = await this.linksFor(physio._id, patientId);
      return links.anyClinic && !links.anyOwn ? "clinic" : "own";
    }
    if (typeof row.appointmentId === "string") {
      const visit = await this.ctx.db.get(row.appointmentId as Id<"appointments">);
      if (visit) return await this.spaceOf("appointments", visit as unknown as AnyRow, physio);
    }
    if (typeof row.episodeId === "string") {
      const episode = await this.ctx.db.get(row.episodeId as Id<"careEpisodes">);
      if (episode) return await this.spaceOf("careEpisodes", episode as unknown as AnyRow, physio);
    }
    if (!patientId) return "own";
    const links = await this.linksFor(physio._id, patientId);
    if (links.clinic && links.own) return "both";
    return links.clinic ? "clinic" : "own";
  }

  /** The physio's own chats: a private patient's in "own", everyone else's (patients, team) in the clinic. */
  private async chatVisible(a: string, b: string): Promise<boolean> {
    const me = this.viewer.me;
    if (!me || (a !== me._id && b !== me._id)) return true;
    const otherId = a === me._id ? b : a;
    let found = this.conversations.get(otherId);
    if (!found) {
      found = (async () => {
        const other = await this.ctx.db.get(otherId as Id<"users">);
        // Rehabify support is the same person in either space
        if (!other || other.role === "admin") return true;
        if (other.role !== "patient") {
          const theirClinic = other.role === "clinic_owner" ? (await this.ctx.db.query("clinics").withIndex("by_owner_id", (q) => q.eq("ownerId", other._id)).first())?._id : other.clinicId;
          if (theirClinic === me.clinicId) return this.viewer.space === "clinic";
          return true;
        }
        const links = await this.linksFor(me._id, other._id);
        if (links.clinic && links.own) return true;
        if (links.clinic) return this.viewer.space === "clinic";
        if (links.own) return this.viewer.space === "own";
        // No care link: a patient of the clinic (its team may message them), or an old booking of their own
        return this.viewer.space === (other.clinicId === me.clinicId ? "clinic" : "own");
      })();
      this.conversations.set(otherId, found);
    }
    return found;
  }

  async visible(table: string, row: AnyRow): Promise<boolean> {
    if (table === "conversations") return this.chatVisible(String(row.participant1Id), String(row.participant2Id));
    if (table === "messages") return this.chatVisible(String(row.senderId), String(row.receiverId));
    const field = (TAGGED as Record<string, string>)[table] ?? "physiotherapistId";
    const physioId = row[field];
    if (typeof physioId !== "string") return true;
    const { me, space, others } = this.viewer;
    if (me && physioId === me._id) {
      const belongs = await this.spaceOf(table, row, me);
      return belongs === "both" || belongs === space;
    }
    const colleague = others.get(physioId);
    return !colleague || (await this.spaceOf(table, row, colleague)) !== "own";
  }

  /** In "own", the physio's account and profile read as an independent physio's. */
  private present<T>(table: string, row: T): T {
    const { me, space } = this.viewer;
    if (!me || space !== "own") return row;
    const doc = row as AnyRow;
    if (table === "users" && doc._id === me._id) {
      // `status` is the clinic owner's switch for its team, so it says nothing about private work
      return { ...row, clinicId: undefined, clinicRoleId: undefined, status: undefined };
    }
    if (table === "physiotherapistProfiles" && doc.userId === me._id) {
      return { ...row, clinicId: undefined, practiceMode: "independent" };
    }
    return row;
  }

  /** The row as the viewer may see it, or undefined when it's in the other space. */
  async pass<T>(table: string, row: T): Promise<{ row: T } | null> {
    if (table === "users" || table === "physiotherapistProfiles") return { row: this.present(table, row) };
    return (await this.visible(table, row as AnyRow)) ? { row } : null;
  }

  /** `query` and everything chained from it, returning only rows the viewer may see. */
  query(table: string, source: any): any {
    const pass = <T>(row: T) => this.pass(table, row);
    const again = (next: any) => this.query(table, next);
    async function* rows() {
      for await (const row of source) {
        const seen = await pass(row);
        if (seen) yield seen.row;
      }
    }
    const take = async (n: number) => {
      const out: unknown[] = [];
      if (n <= 0) return out;
      for await (const row of rows()) {
        out.push(row);
        if (out.length >= n) break;
      }
      return out;
    };
    return {
      withIndex: (...args: unknown[]) => again(source.withIndex(...args)),
      withSearchIndex: (...args: unknown[]) => again(source.withSearchIndex(...args)),
      fullTableScan: () => again(source.fullTableScan()),
      order: (...args: unknown[]) => again(source.order(...args)),
      filter: (...args: unknown[]) => again(source.filter(...args)),
      collect: () => take(Infinity),
      take,
      first: async () => (await take(1))[0] ?? null,
      unique: async () => {
        const found = await take(2);
        if (found.length > 1) throw new Error("unique() query returned more than one result");
        return found[0] ?? null;
      },
      paginate: async (options: unknown) => {
        const result = await source.paginate(options);
        const page = [];
        for (const row of result.page) {
          const seen = await pass(row);
          if (seen) page.push(seen.row);
        }
        return { ...result, page };
      },
      [Symbol.asyncIterator]: rows,
    };
  }

  tableOf(id: string): string | null {
    for (const table of GUARDED) if (this.ctx.db.normalizeId(table as TableNames, id)) return table;
    return null;
  }
}

/**
 * The same ctx without the guard, for the few checks that must see both spaces: whether a time is
 * taken, and the space switch itself. Never return another space's details from it.
 */
export function unguarded<C extends Ctx>(ctx: C): C {
  return ((ctx as unknown as Record<symbol, C | undefined>)[RAW] ?? ctx) as C;
}

async function viewerOf(ctx: Ctx): Promise<Viewer | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const user = await ctx.db
    .query("users")
    .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
    .first();
  if (!user) return null;
  const isTeam = user.role === "clinic_owner" || ((user.role === "physiotherapist" || user.role === "clinic_staff") && user.clinicId);
  if (!isTeam) return null;

  const me = keepsApart(user) ? user : null;
  const space = me ? currentSpace(me) : "clinic";
  // Colleagues' private records matter only to someone looking from the clinic's side
  const others = new Map<string, User>();
  if (space === "clinic") {
    const clinic =
      user.role === "clinic_owner"
        ? await ctx.db.query("clinics").withIndex("by_owner_id", (q) => q.eq("ownerId", user._id)).first()
        : await ctx.db.get(user.clinicId!);
    if (clinic?.hasPrivatePractices) {
      const team = await ctx.db.query("users").withIndex("by_clinic_id", (q) => q.eq("clinicId", clinic._id)).filter((q) => q.eq(q.field("role"), "physiotherapist")).collect();
      for (const person of team) if (person._id !== user._id && keepsApart(person)) others.set(person._id, person);
    }
  }
  return me || others.size > 0 ? { me, space, others } : null;
}

/** The ctx a function runs with: unchanged, unless the signed-in person is on one side of a two-space account. */
export async function guardSpaces<C extends Ctx>(ctx: C): Promise<C> {
  if ((ctx as unknown as Record<symbol, unknown>)[RAW]) return ctx;
  const viewer = await viewerOf(ctx);
  if (!viewer) return ctx;
  const guard = new Guard(ctx, viewer);
  const raw = ctx.db as unknown as Record<string, any>;
  const db = new Proxy(raw, {
    get(target, prop) {
      if (prop === "query") return (table: keyof DataModel & string) => (GUARDED.has(table) ? guard.query(table, target.query(table)) : target.query(table));
      if (prop === "get") {
        return async (...args: string[]) => {
          const row = await target.get(...args);
          if (!row) return row;
          const table = args.length > 1 ? args[0] : guard.tableOf(args[0]);
          if (!table || !GUARDED.has(table)) return row;
          return (await guard.pass(table, row))?.row ?? null;
        };
      }
      const value = target[prop as string];
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { ...ctx, db, [RAW]: ctx } as unknown as C;
}
