"use client";

/**
 * Roster import: choose a CSV, match its columns, preview what will be imported (with a
 * downloadable error report), confirm the HMO may share the data, then save in batches of 500.
 * The file is read in the browser; only the checked rows are sent.
 */
import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { Download, Loader2, Upload } from "@/components/icons";
import { parseCsv, toCsv } from "@/lib/care/csv";
import { ROSTER_BATCH_SIZE, ROSTER_FIELDS, ROSTER_MAX_ROWS, guessColumns, prepareRoster, type ColumnMap, type RosterField } from "@/lib/care/roster";
import { hmoRefs, errorText } from "./refs";
import { btnPrimary, btnSecondary, downloadText, field } from "./ui";
import type { Id } from "@/convex/_generated/dataModel";

export function RosterImport({ orgId, canWrite }: { orgId: Id<"organisations">; canWrite: boolean }) {
  const importBatch = useMutation(hmoRefs.importRosterBatch);
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<string[][] | null>(null);
  const [map, setMap] = useState<ColumnMap>({});
  const [attest, setAttest] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ inserted: number; updated: number; rejected: number } | null>(null);

  const prepared = useMemo(() => (rows ? prepareRoster(rows, map) : null), [rows, map]);
  const header = rows?.[0] ?? [];
  const missingRequired = ROSTER_FIELDS.filter((f) => f.required && map[f.key] === undefined);

  const onFile = async (file: File | undefined) => {
    setResult(null);
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return toast.error("That file is over 10 MB. Split it into smaller files.");
    const text = await file.text();
    const parsed = parseCsv(text);
    if (parsed.length < 2) return toast.error("That file has no member rows.");
    setFileName(file.name);
    setRows(parsed);
    setMap(guessColumns(parsed[0]));
  };

  const run = async () => {
    if (!prepared || !prepared.valid.length) return;
    const batchId = `roster-${Date.now().toString(36)}`;
    const total = prepared.valid.length;
    const totals = { inserted: 0, updated: 0, rejected: 0 };
    setProgress({ done: 0, total });
    try {
      for (let i = 0; i < total; i += ROSTER_BATCH_SIZE) {
        const res = await importBatch({ orgId, batchId, rows: prepared.valid.slice(i, i + ROSTER_BATCH_SIZE), attest, firstBatch: i === 0 });
        totals.inserted += res.inserted;
        totals.updated += res.updated;
        totals.rejected += res.rejected;
        setProgress({ done: Math.min(i + ROSTER_BATCH_SIZE, total), total });
      }
      setResult(totals);
      setRows(null);
      setAttest(false);
      toast.success(`Imported ${total.toLocaleString("en-NG")} members.`);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setProgress(null);
    }
  };

  if (!canWrite) {
    return <p className="text-sm text-pt-faint">Viewers can&apos;t import members. Ask an admin or staff member.</p>;
  }

  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-pt-muted">
        A CSV with at least each member&apos;s <strong>member ID</strong> and <strong>phone number</strong>. Name, date of birth, plan and cover end
        date are optional; share only what you need to. Up to {ROSTER_MAX_ROWS.toLocaleString("en-NG")} rows per file. Re-importing a member ID
        updates that member.
      </p>

      <label className={`${btnSecondary} cursor-pointer`}>
        <Upload className="h-4 w-4" />
        {fileName ? "Choose another file" : "Choose a CSV file"}
        <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ""))} />
      </label>

      {rows && prepared && (
        <div className="space-y-4 rounded-2xl bg-pt-sunken p-4">
          <p className="text-sm font-semibold">
            {fileName}: {(rows.length - 1).toLocaleString("en-NG")} rows
          </p>

          <div className="grid gap-3 sm:grid-cols-3">
            {ROSTER_FIELDS.map((f) => (
              <label key={f.key} className="block text-sm font-medium">
                {f.label}
                {f.required ? " (required)" : " (optional)"}
                <select
                  className={field}
                  value={map[f.key] ?? ""}
                  onChange={(e) => setMap((m) => ({ ...m, [f.key as RosterField]: e.target.value === "" ? undefined : Number(e.target.value) }))}
                >
                  <option value="">Not in this file</option>
                  {header.map((h, i) => (
                    <option key={i} value={i}>
                      {h || `Column ${i + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>

          {missingRequired.length > 0 ? (
            <p className="text-sm font-medium text-red-700">Choose the column for: {missingRequired.map((f) => f.label).join(", ")}.</p>
          ) : (
            <>
              <p className="text-sm">
                Ready to import <strong>{prepared.valid.length.toLocaleString("en-NG")}</strong> members.{" "}
                {prepared.problems.length > 0 && (
                  <>
                    <strong>{prepared.problems.length.toLocaleString("en-NG")}</strong> rows need fixing.{" "}
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 font-semibold underline"
                      onClick={() =>
                        downloadText(
                          "roster-errors.csv",
                          toCsv(["line", "member_id", "problem"], prepared.problems.map((p) => [p.line, p.enroleeRef, p.problem]))
                        )
                      }
                    >
                      <Download className="h-3.5 w-3.5" /> Download the error report
                    </button>
                  </>
                )}
                {prepared.tooMany && ` Only the first ${ROSTER_MAX_ROWS.toLocaleString("en-NG")} rows are used.`}
              </p>

              {prepared.valid.length > 0 && (
                <div className="overflow-x-auto rounded-xl bg-pt-surface">
                  <table className="w-full text-left text-sm">
                    <caption className="sr-only">First five members to import</caption>
                    <thead>
                      <tr className="border-b text-xs uppercase text-pt-faint">
                        <th className="px-3 py-2">Member ID</th>
                        <th className="px-3 py-2">Phone</th>
                        <th className="px-3 py-2">Plan</th>
                        <th className="px-3 py-2">Cover ends</th>
                      </tr>
                    </thead>
                    <tbody>
                      {prepared.valid.slice(0, 5).map((r) => (
                        <tr key={r.enroleeRef} className="border-b last:border-0">
                          <td className="px-3 py-2 font-mono text-xs">{r.enroleeRef}</td>
                          <td className="px-3 py-2">{r.phoneE164}</td>
                          <td className="px-3 py-2">{r.planName ?? "–"}</td>
                          <td className="px-3 py-2">{r.validUntil ?? "–"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <label className="flex cursor-pointer items-start gap-3 text-[15px]">
                <input type="checkbox" className="mt-1 h-5 w-5 accent-pt-ink" checked={attest} onChange={(e) => setAttest(e.target.checked)} />
                <span>I confirm my organisation is authorised to share this member data with Rehabify for its members&apos; care.</span>
              </label>

              <button type="button" className={btnPrimary} disabled={!attest || !prepared.valid.length || !!progress} onClick={run}>
                {progress && <Loader2 className="h-4 w-4 animate-spin" />}
                {progress
                  ? `Importing ${progress.done.toLocaleString("en-NG")} of ${progress.total.toLocaleString("en-NG")}…`
                  : `Import ${prepared.valid.length.toLocaleString("en-NG")} members`}
              </button>
            </>
          )}
        </div>
      )}

      {result && (
        <p role="status" className="rounded-xl bg-pt-sunken p-3 text-sm">
          Done: {result.inserted.toLocaleString("en-NG")} new, {result.updated.toLocaleString("en-NG")} updated
          {result.rejected ? `, ${result.rejected.toLocaleString("en-NG")} rejected by the server checks` : ""}.
        </p>
      )}
    </div>
  );
}
