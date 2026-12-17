/**
 * HMO member roster and provider network uploads (Rehabify Care, P4): column mapping, checks and
 * normalisation, shared by the portal (preview and error report) and Convex (re-checked on save).
 * Name and date of birth are optional: HMOs share only what's needed (data minimisation).
 */
import { NIGERIAN_STATES, normalizeNigerianPhone } from "./hmoApplication";

export const ROSTER_MAX_ROWS = 20_000;
export const ROSTER_BATCH_SIZE = 500;

export const ROSTER_FIELDS = [
  { key: "enroleeRef", label: "Member ID", required: true, hints: ["enrolee id", "enrollee id", "member id", "hmo id", "id", "enrolee no", "enrollee number", "member number"] },
  { key: "phone", label: "Phone", required: true, hints: ["phone", "phone number", "mobile", "telephone", "gsm", "whatsapp"] },
  { key: "name", label: "Name", required: false, hints: ["name", "full name", "member name", "enrolee name"] },
  { key: "dob", label: "Date of birth", required: false, hints: ["dob", "date of birth", "birth date", "birthday"] },
  { key: "planName", label: "Plan", required: false, hints: ["plan", "plan name", "package", "scheme"] },
  { key: "validUntil", label: "Cover ends", required: false, hints: ["valid until", "expiry", "expiry date", "cover end", "end date"] },
] as const;

export type RosterField = (typeof ROSTER_FIELDS)[number]["key"];
export type ColumnMap = Partial<Record<RosterField, number>>;

export type RosterRow = {
  enroleeRef: string;
  phoneE164: string;
  name?: string;
  dob?: string;
  planName?: string;
  validUntil?: string;
};

export type RowProblem = { line: number; enroleeRef: string; problem: string };

const norm = (s: string) => s.trim().toLowerCase().replace(/[_\-.]+/g, " ").replace(/\s+/g, " ");

/** Guesses which column holds which field from the header row. */
export function guessColumns(header: string[]): ColumnMap {
  const map: ColumnMap = {};
  const used = new Set<number>();
  for (const field of ROSTER_FIELDS) {
    const idx = header.findIndex((h, i) => !used.has(i) && (field.hints as readonly string[]).includes(norm(h)));
    if (idx >= 0) {
      map[field.key] = idx;
      used.add(idx);
    }
  }
  return map;
}

/** YYYY-MM-DD from 2026-01-31, 31/01/2026 or 31-01-2026 (day first, as written in Nigeria). */
export function normaliseDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  let y: number, m: number, d: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s))) [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const cleanRef = (s: string) => s.trim().slice(0, 64);

/** Checks and normalises one roster row. Returns the row or the reason it can't be used. */
export function checkRosterRow(input: Partial<Record<RosterField, string>>): { row: RosterRow } | { problem: string } {
  const enroleeRef = cleanRef(input.enroleeRef ?? "");
  if (!enroleeRef) return { problem: "Member ID is missing" };
  if (!/^[A-Za-z0-9/_.\- ]+$/.test(enroleeRef)) return { problem: "Member ID has characters we can't use" };
  const phoneE164 = normalizeNigerianPhone(input.phone ?? "");
  if (!phoneE164) return { problem: "Phone isn't a Nigerian number" };
  const row: RosterRow = { enroleeRef, phoneE164 };
  const name = (input.name ?? "").trim();
  if (name) row.name = name.slice(0, 120);
  if ((input.dob ?? "").trim()) {
    const dob = normaliseDate(input.dob ?? "");
    if (!dob) return { problem: "Date of birth isn't a date (use 31/01/1990)" };
    row.dob = dob;
  }
  const plan = (input.planName ?? "").trim();
  if (plan) row.planName = plan.slice(0, 80);
  if ((input.validUntil ?? "").trim()) {
    const until = normaliseDate(input.validUntil ?? "");
    if (!until) return { problem: "Cover end isn't a date (use 31/12/2027)" };
    row.validUntil = until;
  }
  return { row };
}

/**
 * Applies a column map to parsed CSV rows (first row is the header). Duplicate member IDs keep the
 * last row and are reported. Lines are 1-based like a spreadsheet, counting the header.
 */
export function prepareRoster(rows: string[][], map: ColumnMap): { valid: RosterRow[]; problems: RowProblem[]; tooMany: boolean } {
  const body = rows.slice(1);
  const tooMany = body.length > ROSTER_MAX_ROWS;
  const byRef = new Map<string, RosterRow>();
  const problems: RowProblem[] = [];
  const lineOf = new Map<string, number>();
  body.slice(0, ROSTER_MAX_ROWS).forEach((cells, i) => {
    const line = i + 2;
    const get = (k: RosterField) => (map[k] === undefined ? "" : cells[map[k] as number] ?? "");
    const res = checkRosterRow({ enroleeRef: get("enroleeRef"), phone: get("phone"), name: get("name"), dob: get("dob"), planName: get("planName"), validUntil: get("validUntil") });
    if ("problem" in res) {
      problems.push({ line, enroleeRef: cleanRef(get("enroleeRef")), problem: res.problem });
      return;
    }
    const key = res.row.enroleeRef.toUpperCase();
    if (byRef.has(key)) problems.push({ line: lineOf.get(key)!, enroleeRef: res.row.enroleeRef, problem: `Duplicate member ID; line ${line} was used instead` });
    byRef.set(key, res.row);
    lineOf.set(key, line);
  });
  return { valid: [...byRef.values()], problems, tooMany };
}

// ── Provider network ────────────────────────────────────────────────────────────────────────────

export const PROVIDER_COLUMNS = ["name", "type", "state", "address", "phone", "services"] as const;

export type ProviderRow = { name: string; type: string; state: string; address?: string; phoneE164?: string; services: string[] };

const STATE_LOOKUP = new Map<string, string>([
  ...NIGERIAN_STATES.map((s) => [s.toLowerCase(), s] as [string, string]),
  ["fct", "FCT (Abuja)"],
  ["abuja", "FCT (Abuja)"],
  ["federal capital territory", "FCT (Abuja)"],
]);

/** Provider CSV with a header of name, type, state, address, phone, services (services split by ;). */
export function prepareProviders(rows: string[][]): { valid: ProviderRow[]; problems: RowProblem[] } {
  const header = (rows[0] ?? []).map(norm);
  const col = (k: string) => header.indexOf(k);
  const valid: ProviderRow[] = [];
  const problems: RowProblem[] = [];
  rows.slice(1, 5001).forEach((cells, i) => {
    const get = (k: string) => (col(k) >= 0 ? (cells[col(k)] ?? "").trim() : "");
    const name = get("name").slice(0, 160);
    const state = STATE_LOOKUP.get(get("state").toLowerCase().replace(/ state$/, ""));
    if (!name) return problems.push({ line: i + 2, enroleeRef: "", problem: "Name is missing" }) && undefined;
    if (!state) return problems.push({ line: i + 2, enroleeRef: name, problem: "State isn't a Nigerian state" }) && undefined;
    const phoneRaw = get("phone");
    const phoneE164 = phoneRaw ? normalizeNigerianPhone(phoneRaw) ?? undefined : undefined;
    if (phoneRaw && !phoneE164) return problems.push({ line: i + 2, enroleeRef: name, problem: "Phone isn't a Nigerian number" }) && undefined;
    valid.push({
      name,
      type: (get("type") || "Facility").slice(0, 60),
      state,
      address: get("address").slice(0, 300) || undefined,
      phoneE164,
      services: get("services").split(/[;|]/).map((s) => s.trim()).filter(Boolean).slice(0, 20),
    });
  });
  return { valid, problems };
}
