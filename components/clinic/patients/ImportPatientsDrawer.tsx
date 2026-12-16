'use client'

import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { CheckCircle2, Download, Upload } from '@/components/icons'
import { Field, FormDrawer, downloadCsv, selectClass } from '@/components/clinic/formKit'
import { errorText } from '@/components/clinic/hmo/hmoApi'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { parseCsv, spreadsheetDate } from '@/lib/csv'
import { playSound } from '@/lib/sounds'

type Gender = 'male' | 'female' | 'other' | 'prefer_not_to_say'
type ImportRow = {
  rowNumber: number
  firstName: string
  lastName: string
  phoneNumber?: string
  email?: string
  dateOfBirth?: string
  gender?: Gender
  address?: string
  city?: string
  medicalHistorySummary?: string
  initialDiagnosis?: string
  clinicianId?: Id<'users'>
  hmoName?: string
  enrolleeId?: string
}
type RowResult = { rowNumber: number; status: 'added' | 'linked' | 'existing' | 'skipped'; reason?: string; note?: string }

const importRef = makeFunctionReference<
  'mutation',
  { rows: ImportRow[]; defaultClinicianId?: Id<'users'>; notify: boolean },
  { results: RowResult[] }
>('clinicImport:importClinicPatients')
const cliniciansRef = makeFunctionReference<'query', Record<string, never>, { id: string; name: string; isOwner?: boolean; isMe?: boolean }[]>(
  'clinicTools:getClinicClinicianOptions'
)

/** What each column can hold, with the headings clinics usually give it. */
const FIELDS = [
  { key: 'fullName', label: 'Full name (one column)', guesses: ['name', 'full name', 'patient name', 'patient', 'names'] },
  { key: 'firstName', label: 'First name', guesses: ['first name', 'firstname', 'first', 'given name', 'forename'] },
  { key: 'lastName', label: 'Last name', guesses: ['last name', 'lastname', 'surname', 'family name', 'last'] },
  { key: 'phoneNumber', label: 'Phone', guesses: ['phone', 'phone number', 'mobile', 'mobile number', 'telephone', 'tel', 'whatsapp', 'gsm'] },
  { key: 'email', label: 'Email', guesses: ['email', 'email address', 'e-mail'] },
  { key: 'dateOfBirth', label: 'Date of birth', guesses: ['date of birth', 'dob', 'birthday', 'birth date', 'd.o.b'] },
  { key: 'gender', label: 'Gender', guesses: ['gender', 'sex'] },
  { key: 'address', label: 'Address', guesses: ['address', 'home address', 'street'] },
  { key: 'city', label: 'City or town', guesses: ['city', 'town', 'lga', 'area', 'location'] },
  { key: 'initialDiagnosis', label: 'Diagnosis', guesses: ['diagnosis', 'condition', 'complaint', 'presenting complaint', 'problem'] },
  { key: 'medicalHistorySummary', label: 'Medical history', guesses: ['medical history', 'history', 'pmh', 'past medical history', 'notes'] },
  { key: 'clinician', label: 'Clinician', guesses: ['clinician', 'physio', 'physiotherapist', 'therapist', 'pt', 'doctor'] },
  { key: 'hmoName', label: 'HMO', guesses: ['hmo', 'insurance', 'insurer', 'hmo name'] },
  { key: 'enrolleeId', label: 'Enrollee ID', guesses: ['enrollee id', 'enrolee id', 'enrollee', 'hmo id', 'insurance id', 'policy number', 'member id'] },
] as const
type FieldKey = (typeof FIELDS)[number]['key']

const BATCH = 25
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

function guessMapping(header: string[]): Partial<Record<FieldKey, number>> {
  const mapping: Partial<Record<FieldKey, number>> = {}
  const used = new Set<number>()
  for (const field of FIELDS) {
    const index = header.findIndex((h, i) => !used.has(i) && (field.guesses as readonly string[]).includes(norm(h)))
    if (index >= 0) {
      mapping[field.key] = index
      used.add(index)
    }
  }
  // A name column plus first/last columns: the separate ones win
  if (mapping.firstName !== undefined && mapping.lastName !== undefined) delete mapping.fullName
  return mapping
}

function genderOf(value: string): Gender | undefined {
  const v = norm(value)
  if (['m', 'male', 'man', 'boy'].includes(v)) return 'male'
  if (['f', 'female', 'woman', 'girl'].includes(v)) return 'female'
  if (v === 'other') return 'other'
  return undefined
}

/**
 * Patients › Import: a CSV saved from Excel or Google Sheets. Columns are matched by their
 * headings (and can be changed), problems are shown before anything is saved, and rows are added
 * like "Add patient" in batches. Nobody is messaged unless the clinic ticks it.
 */
export function ImportPatientsDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  // An independent physio's patients are all their own: no clinician to choose
  const { isSoloPractice } = useClinicAccess()
  const clinicians = useQuery(cliniciansRef, open && !isSoloPractice ? {} : 'skip')
  const runImport = useMutation(importRef)
  const fileRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState('')
  const [table, setTable] = useState<string[][]>([])
  const [mapping, setMapping] = useState<Partial<Record<FieldKey, number>>>({})
  const [defaultClinician, setDefaultClinician] = useState('')
  const [notify, setNotify] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [results, setResults] = useState<RowResult[] | null>(null)

  const team = useMemo(() => (clinicians ?? []).filter((c) => !c.isOwner), [clinicians])
  const header = table[0] ?? []
  const body = table.slice(1)

  const reset = () => {
    setFileName('')
    setTable([])
    setMapping({})
    setNotify(false)
    setProgress(null)
    setResults(null)
  }
  const close = () => {
    if (progress && !results) return
    reset()
    onClose()
  }

  const readFile = async (file: File) => {
    if (file.size > 5 * 1024 * 1024) return toast.error('That file is over 5 MB. Split it into smaller files.')
    if (/\.(xlsx|xls)$/i.test(file.name)) {
      return toast.error('Save it as CSV first: in Excel, File › Save As › CSV (Comma delimited). Then upload that file.')
    }
    const rows = parseCsv(await file.text())
    if (rows.length < 2) return toast.error('No patients found. The first row should be the column headings.')
    if (rows.length > 5001) return toast.error('Up to 5,000 patients at a time. Split the file in two.')
    setFileName(file.name)
    setTable(rows)
    setMapping(guessMapping(rows[0]))
    setResults(null)
    if (!defaultClinician && team.length === 1) setDefaultClinician(team[0].id)
  }

  const cell = (row: string[], key: FieldKey) => {
    const index = mapping[key]
    return index === undefined ? '' : (row[index] ?? '').trim()
  }

  /** Every data row as the import sends it, with what's wrong with it (if anything). */
  const prepared = useMemo(() => {
    const byName = new Map(team.map((c) => [norm(c.name), c.id]))
    return body.map((row, i) => {
      let firstName = cell(row, 'firstName')
      let lastName = cell(row, 'lastName')
      const full = cell(row, 'fullName')
      if ((!firstName || !lastName) && full) {
        const parts = full.split(/\s+/)
        firstName = firstName || parts[0] || ''
        lastName = lastName || parts.slice(1).join(' ')
      }
      const dobText = cell(row, 'dateOfBirth')
      const dob = dobText ? spreadsheetDate(dobText) : null
      const clinicianName = cell(row, 'clinician')
      const clinicianId = clinicianName
        ? byName.get(norm(clinicianName)) ?? team.find((c) => norm(c.name).includes(norm(clinicianName)) || norm(clinicianName).includes(norm(c.name)))?.id
        : undefined
      const problems: string[] = []
      if (!firstName || !lastName) problems.push('needs a first and last name')
      // Not invited now: a clinic's patient can come in as Record only without a number (needed to invite them later)
      if (!cell(row, 'phoneNumber') && (notify || isSoloPractice)) problems.push('no phone number')
      if (dobText && !dob) problems.push(`date of birth "${dobText}" not understood`)
      const out: ImportRow = {
        rowNumber: i + 2,
        firstName,
        lastName,
        phoneNumber: cell(row, 'phoneNumber') || undefined,
        email: cell(row, 'email') || undefined,
        dateOfBirth: dob ?? undefined,
        gender: genderOf(cell(row, 'gender')),
        address: cell(row, 'address') || undefined,
        city: cell(row, 'city') || undefined,
        medicalHistorySummary: cell(row, 'medicalHistorySummary') || undefined,
        initialDiagnosis: cell(row, 'initialDiagnosis') || undefined,
        clinicianId: clinicianId as Id<'users'> | undefined,
        hmoName: cell(row, 'hmoName') || undefined,
        enrolleeId: cell(row, 'enrolleeId') || undefined,
      }
      // A date of birth that can't be read is left out; the rest stop the row
      const blocked = problems.some((x) => !x.startsWith('date of birth'))
      return { row: out, problems, blocked, clinicianUnknown: Boolean(clinicianName && !clinicianId) }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, mapping, team, notify, isSoloPractice])

  const blocking = prepared.filter((p) => p.blocked)
  const ready = prepared.filter((p) => !p.blocked)
  const unknownClinicians = prepared.filter((p) => p.clinicianUnknown).length

  const start = async () => {
    if (!defaultClinician && !isSoloPractice) return toast.error('Choose the clinician for patients without one')
    const rows = ready.map((p) => p.row)
    setProgress({ done: 0, total: rows.length })
    const all: RowResult[] = blocking.map((p) => ({ rowNumber: p.row.rowNumber, status: 'skipped' as const, reason: capitalise(p.problems.join(', ')) }))
    try {
      for (let i = 0; i < rows.length; i += BATCH) {
        const { results: batch } = await runImport({
          rows: rows.slice(i, i + BATCH),
          defaultClinicianId: isSoloPractice ? undefined : (defaultClinician as Id<'users'>),
          notify,
        })
        all.push(...batch)
        setProgress({ done: Math.min(rows.length, i + BATCH), total: rows.length })
      }
      playSound('success')
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'The import stopped. The patients added so far are saved; upload the file again to add the rest.'))
    }
    setResults(all.sort((a, b) => a.rowNumber - b.rowNumber))
  }

  const counts = results && {
    added: results.filter((r) => r.status === 'added' || r.status === 'linked').length,
    existing: results.filter((r) => r.status === 'existing').length,
    skipped: results.filter((r) => r.status === 'skipped').length,
    notes: results.filter((r) => r.note).length,
  }

  const downloadProblems = () => {
    if (!results) return
    const byRow = new Map(results.map((r) => [r.rowNumber, r]))
    downloadCsv(
      `Not imported - ${fileName.replace(/\.csv$/i, '')}`,
      ['Row', 'Problem', ...header],
      body
        .map((row, i) => ({ row, result: byRow.get(i + 2) }))
        .filter(({ result }) => result && (result.status === 'skipped' || result.note))
        .map(({ row, result }) => [result!.rowNumber, result!.reason ?? result!.note ?? '', ...row])
    )
  }

  const busy = progress !== null && results === null
  return (
    <FormDrawer
      open={open}
      onClose={close}
      title="Import patients"
      description="From a spreadsheet: save it as CSV in Excel or Google Sheets, with column headings in the first row."
      submitLabel={results ? undefined : `Import ${ready.length} patient${ready.length === 1 ? '' : 's'}`}
      onSubmit={results ? undefined : start}
      busy={busy}
      disabled={table.length === 0 || ready.length === 0 || (!defaultClinician && !isSoloPractice)}
      wide
      extraFooter={
        results ? (
          <Button
            onClick={() => {
              reset()
              onClose()
            }}
          >
            Done
          </Button>
        ) : undefined
      }
    >
      {results && counts ? (
        <div className="space-y-3">
          <div className="flex items-start gap-3 rounded-xl border border-pt-line bg-pt-sunken px-4 py-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-pt-green-fg" />
            <div className="text-sm text-pt-ink">
              <p className="font-medium">
                {counts.added} patient{counts.added === 1 ? '' : 's'} added
              </p>
              <p className="text-pt-muted">
                {[
                  counts.existing > 0 && `${counts.existing} already with you`,
                  counts.skipped > 0 && `${counts.skipped} not imported`,
                  counts.notes > 0 && `${counts.notes} with a note`,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Nothing was skipped.'}
              </p>
              <p className="mt-1 text-pt-muted">
                {notify ? 'They get their invite and Joy’s hello on WhatsApp.' : 'Nobody was messaged. They’re Record only until you send their invites.'}
              </p>
            </div>
          </div>
          {(counts.skipped > 0 || counts.notes > 0) && (
            <>
              <ul className="max-h-60 space-y-1 overflow-y-auto rounded-xl border border-pt-line p-3 text-xs text-pt-muted">
                {results
                  .filter((r) => r.status === 'skipped' || r.note)
                  .slice(0, 200)
                  .map((r) => (
                    <li key={r.rowNumber}>
                      Row {r.rowNumber}: {r.reason ?? r.note}
                    </li>
                  ))}
              </ul>
              <Button variant="outline" size="sm" onClick={downloadProblems}>
                <Download className="mr-1.5 h-4 w-4" />
                Download these rows to fix
              </Button>
            </>
          )}
        </div>
      ) : (
        <>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv,.txt"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void readFile(file)
              e.target.value = ''
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="flex w-full flex-col items-center gap-2 rounded-2xl border border-dashed border-pt-line-strong bg-pt-sunken px-4 py-6 text-center hover:bg-pt-hover"
          >
            <Upload className="h-6 w-6 text-pt-muted" />
            <span className="text-sm font-medium text-pt-ink">{fileName || 'Choose a CSV file'}</span>
            <span className="text-xs text-pt-muted">
              {table.length > 1 ? `${body.length} row${body.length === 1 ? '' : 's'} found · choose another` : isSoloPractice ? 'Name and phone are needed for each patient.' : 'Each patient needs a name, and a phone number to be invited.'}
            </span>
          </button>

          {table.length > 1 && (
            <>
              <div className="space-y-2">
                <p className="text-xs font-medium text-pt-ink">Which column is which</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {FIELDS.map((field) => (
                    <label key={field.key} className="flex items-center gap-2 text-xs text-pt-muted">
                      <span className="w-28 shrink-0">{field.label}</span>
                      <select
                        value={mapping[field.key] ?? ''}
                        onChange={(e) => setMapping({ ...mapping, [field.key]: e.target.value === '' ? undefined : Number(e.target.value) })}
                        className={`${selectClass} h-9`}
                        disabled={busy}
                      >
                        <option value="">Not in the file</option>
                        {header.map((h, i) => (
                          <option key={i} value={i}>
                            {h || `Column ${i + 1}`}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              </div>

              {!isSoloPractice && (
              <Field label="Clinician for patients without one" hint={unknownClinicians > 0 ? `${unknownClinicians} row${unknownClinicians === 1 ? ' names a clinician' : 's name clinicians'} not on your team: they go to this clinician.` : 'Rows naming a clinician on your team go to them.'}>
                <select value={defaultClinician} onChange={(e) => setDefaultClinician(e.target.value)} className={selectClass} disabled={busy}>
                  <option value="">{clinicians === undefined ? 'Loading…' : 'Choose a clinician'}</option>
                  {team.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              )}

              <label className="flex items-start gap-2 text-sm text-pt-ink">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-pt-ink" checked={notify} onChange={(e) => setNotify(e.target.checked)} disabled={busy} />
                <span>
                  Invite them now
                  <span className="block text-xs text-pt-muted">
                    Each new patient gets the email invite and Joy&apos;s WhatsApp hello. Leave it off to add them as Record only: nothing is sent until you invite them.
                  </span>
                </span>
              </label>

              {/* Preview: the first rows as they'll be saved, then what's wrong */}
              <div className="overflow-x-auto rounded-xl border border-pt-line">
                <table className="w-full min-w-[480px] text-left text-xs">
                  <thead className="bg-pt-sunken text-pt-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">Name</th>
                      <th className="px-3 py-2 font-medium">Phone</th>
                      <th className="px-3 py-2 font-medium">Born</th>
                      <th className="px-3 py-2 font-medium">Diagnosis</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-pt-line text-pt-ink">
                    {prepared.slice(0, 5).map((p) => (
                      <tr key={p.row.rowNumber}>
                        <td className="px-3 py-2">{`${p.row.firstName} ${p.row.lastName}`.trim() || '—'}</td>
                        <td className="px-3 py-2">{p.row.phoneNumber ?? '—'}</td>
                        <td className="px-3 py-2">{p.row.dateOfBirth ?? '—'}</td>
                        <td className="max-w-[160px] truncate px-3 py-2">{p.row.initialDiagnosis ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="text-sm text-pt-ink">
                <span className="font-medium">{ready.length}</span> ready to import
                {blocking.length > 0 && (
                  <span className="text-pt-amber-fg">
                    {' '}
                    · {blocking.length} can&apos;t be imported (
                    {blocking
                      .slice(0, 3)
                      .map((p) => `row ${p.row.rowNumber}: ${p.problems.join(', ')}`)
                      .join('; ')}
                    {blocking.length > 3 ? '…' : ''})
                  </span>
                )}
              </p>
              <p className="text-xs text-pt-muted">
                Patients already with you (same name and phone, or same email) are left as they are. HMO cover is saved when the HMO is on your list
                (Billing › HMO claims).
              </p>

              {progress && (
                <div className="space-y-1">
                  <div className="h-2 overflow-hidden rounded-full bg-pt-sunken">
                    <div className="h-full rounded-full bg-pt-primary transition-all" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
                  </div>
                  <p className="text-xs text-pt-muted">
                    {progress.done} of {progress.total}…
                  </p>
                </div>
              )}
            </>
          )}
        </>
      )}
    </FormDrawer>
  )
}

const capitalise = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
