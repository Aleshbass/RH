'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useAction, useMutation, useQuery } from 'convex/react'
import { format, formatDistanceToNow } from 'date-fns'
import { makeFunctionReference } from 'convex/server'
import { AlertTriangle, CheckCircle2, ChevronDown, Copy, HeartPulse, History, Loader2, Mail, Mic, NotebookPen, Paperclip, Pencil, Plus, Receipt, Ruler, Share2, Trash2 } from '@/components/icons'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, InfoTip, Panel, StatusBadge, formatNaira, primaryButtonClass, secondaryButtonClass } from '@/components/physio/ui'
import { useFileUpload } from '@/lib/hooks/useFileUpload'
import { cn } from '@/lib/utils'
import { practiceDisplay } from '@/lib/practiceDisplay'
import { NoteMediaView } from '@/components/physio/NoteMedia'
import { programError } from '@/components/exercise-programs/errors'
import { DIFFICULTY_LABELS, EXERCISES_LABELS, HIGH_PAIN, MOOD_LABELS, PainPill, useWorkspaceReadOnly, type ExerciseLog, type Workspace } from './shared'
import { NoteDrawer, type EditableNote } from './WorkspaceDrawers'
import { NoteHistoryDrawer } from './NoteHistoryDrawer'
import { DeleteNoteDialog, canDeleteNote } from './DeleteNoteDialog'
import { ShareNoteDialog, type ShareableNote } from './ShareNoteDialog'
import { RecordPaymentReceived } from '@/components/physio/billing/RecordPaymentReceived'
import { DocumentManager, type DocumentType, type ManagedDocument } from '@/components/patient-documents/DocumentManager'
import { MeasureList } from '@/components/physio/notes/MeasureList'
import { NOTE_TYPE_LABELS, previousBySeries, type ClinicalNote } from '@/components/physio/notes/progress'
import { RECORD_NOTES_PAGE } from '@/lib/offline/caseload'
import { useOutbox, type OutboxItem } from '@/lib/offline/outbox'

// ─────────────────────────────────────────────────────────────────────────────
// Clinical notes
// ─────────────────────────────────────────────────────────────────────────────

/** A note as getClinicalNotes returns it, with who wrote it and its history count. */
type NoteRow = ClinicalNote & {
  goals?: string
  authorName: string
  mine: boolean
  revisionCount: number
  /** Shared with the patient (visitNotesShared.ts); missing on notes cached before it existed */
  sharedWithPatientAt?: number | null
  patientMessage?: string | null
}
/** A measured note from getClinicalNoteMeasures (the whole record, without text or media). */
type MeasuredNote = Pick<ClinicalNote, '_id' | 'sessionDate' | 'noteType' | 'measures'> & { authorName: string; mine: boolean }

const getClinicalNotesRef = makeFunctionReference<'query', { patientId: Id<'users'>; limit?: number }, NoteRow[]>('physioCare:getClinicalNotes')
const getClinicalNoteMeasuresRef = makeFunctionReference<'query', { patientId: Id<'users'> }, MeasuredNote[]>(
  'physioCare:getClinicalNoteMeasures'
)
// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
const markExerciseLogReviewedRef = makeFunctionReference<'mutation', { logId: string }, unknown>('physioCare:markExerciseLogReviewed')
const markCheckInReviewedRef = makeFunctionReference<'mutation', { checkInId: string }, unknown>('physioCare:markCheckInReviewed')
const getPatientDocumentsRef = makeFunctionReference<'query', { patientUserId: string }, unknown>('files:getPatientDocumentsForPhysio')
const attachPatientFileRef = makeFunctionReference<
  'mutation',
  { patientId: string; storageId: Id<'_storage'>; fileName: string; fileSize: number; contentType: string; documentType: string },
  unknown
>('physioCare:attachPatientFile')
const getMyInvoicesRef = makeFunctionReference<'query', { patientId: string; limit?: number }, unknown>('billing:getMyInvoices')
const createPhysioPaymentLinkRef = makeFunctionReference<
  'action',
  { invoiceId: string; emailPatient: boolean },
  { paymentLink: string; emailed: boolean }
>('physioBilling:createPhysioPaymentLink')
const recordPaymentRef = makeFunctionReference<
  'mutation',
  { invoiceId: string; paymentAmount: number; paymentMethod: string; paymentReference?: string; notes?: string },
  unknown
>('billing:recordPayment')

/** Notes shown at first, and how many more each "Show older notes" adds. */
// The first page of notes; the offline caseload download asks for the same (lib/offline/caseload.ts)
const NOTES_PAGE = RECORD_NOTES_PAGE

/**
 * A note's text without the template prompts left empty ("How it started:" with nothing after it),
 * so a half-filled template doesn't read as a long list of blanks.
 */
function filledText(text: string | undefined | null): string {
  if (!text) return ''
  return text
    .split(/\r?\n/)
    .filter((line) => !/^\s*[^:\n]{1,48}:\s*$/.test(line))
    .join('\n')
    .trim()
}

/** Written on a later day than the visit it documents (a visit added afterwards). */
function writtenLater(note: { writtenAt?: number | null }) {
  return typeof note.writtenAt === 'number'
}

/** One line that says what the note is about: the assessment, else the first filled line. */
function noteSummary(note: NoteRow): string {
  const assessment = filledText(note.diagnosis).split('\n')[0]
  if (assessment) return assessment
  for (const text of [note.subjectiveAssessment, note.treatmentAdministered, note.objectiveAssessment, note.planForNextSession, note.goals]) {
    const first = filledText(text).split('\n')[0]
    if (first) return first
  }
  return 'No written details'
}

/** A note written offline that hasn't reached the server yet (it can't be edited until it has). */
function WaitingNote({ change }: { change: OutboxItem }) {
  const args = change.args as Record<string, unknown>
  const text = (key: string) => (typeof args[key] === 'string' ? (args[key] as string) : undefined)
  const sections = (
    [
      ['Subjective', text('subjectiveAssessment')],
      ['Objective', text('objectiveAssessment')],
      ['Assessment', text('diagnosis')],
      ['Treatment', text('treatmentAdministered')],
      ['Plan', text('planForNextSession')],
    ] as const
  ).filter(([, value]) => Boolean(value))
  const measures = (Array.isArray(args.measures) ? args.measures : []) as NonNullable<ClinicalNote['measures']>
  return (
    <Panel>
      <div className="space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-pt-ink">{format(change.createdAt, 'EEEE d MMMM yyyy')}</p>
          <div className="flex flex-wrap items-center gap-1">
            <StatusBadge tone={change.status === 'pending' ? 'amber' : 'rose'}>
              {change.status === 'pending' ? 'Waiting to send' : 'Couldn’t send'}
            </StatusBadge>
            <StatusBadge tone="teal">{NOTE_TYPE_LABELS[text('noteType') ?? ''] ?? 'Note'}</StatusBadge>
          </div>
        </div>
        <p className="text-xs text-pt-muted">
          {change.status === 'pending'
            ? 'Written offline and saved on this phone. It’s sent when you’re back online; you can edit it after that.'
            : change.error ?? 'Open “Waiting to send” to retry it.'}
        </p>
        <dl className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {sections.map(([label, value]) => (
            <div key={label}>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-pt-faint">{label}</dt>
              <dd className="mt-0.5 whitespace-pre-line text-sm text-pt-ink">{value}</dd>
            </div>
          ))}
        </dl>
        {measures.length > 0 && (
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-pt-faint">Measures</p>
            <MeasureList measures={measures} />
          </div>
        )}
      </div>
    </Panel>
  )
}

/** A note from the list, as the note drawer edits it. */
function toEditable(note: NoteRow): EditableNote {
  return {
    _id: note._id,
    sessionDate: note.sessionDate,
    version: note.editedAt ?? 0,
    noteType: note.noteType,
    subjectiveAssessment: note.subjectiveAssessment,
    objectiveAssessment: note.objectiveAssessment,
    treatmentAdministered: note.treatmentAdministered,
    planForNextSession: note.planForNextSession,
    diagnosis: note.diagnosis,
    measures: note.measures ?? [],
    hasMedia: Boolean(note.voiceNote) || Boolean(note.attachments?.length),
  }
}

export function NotesTab({
  workspace,
  onWrite,
  focusNoteId = null,
  onFocused,
}: {
  workspace: Workspace
  onWrite: () => void
  /** A note to bring into view and open, e.g. from a visit on the schedule (?note=<id>); the physio's own opens for editing */
  focusNoteId?: string | null
  /** Called once the focused note has been shown (or isn't among the notes loaded) */
  onFocused?: () => void
}) {
  const patientId = workspace.patient._id
  const [shown, setShown] = useState(NOTES_PAGE)
  // One more than shown, so we know whether there are older notes
  const result = useQuery(getClinicalNotesRef, { patientId, limit: shown + 1 })
  // Keep the list on screen while older notes load
  const lastResult = useRef<NoteRow[] | undefined>(undefined)
  if (result !== undefined) lastResult.current = result
  const loaded = result ?? lastResult.current
  const notes = loaded?.slice(0, shown)
  const hasOlder = (loaded?.length ?? 0) > shown
  const loadingOlder = result === undefined && loaded !== undefined
  // Measures across the whole record, so "since last time" still works for older notes
  const measured = useQuery(getClinicalNoteMeasuresRef, { patientId }) as ClinicalNote[] | undefined
  const isActive = workspace.episode.status === 'active'
  const [editing, setEditing] = useState<EditableNote | null>(null)
  const [historyId, setHistoryId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [sharing, setSharing] = useState<ShareableNote | null>(null)
  // The note opened from a link, outlined for a moment so the eye finds it
  const [highlightId, setHighlightId] = useState<string | null>(null)
  // Which notes are unfolded. Until the physio opens or closes one, only the newest is open.
  const [openIds, setOpenIds] = useState<Set<string> | null>(null)
  const isOpen = (id: string) => (openIds ? openIds.has(id) : id === notes?.[0]?._id)
  const toggle = (id: string) =>
    setOpenIds((current) => {
      const next = new Set(current ?? (notes?.[0] ? [notes[0]._id] : []))
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const allOpen = Boolean(notes?.length) && notes!.every((n) => isOpen(n._id))
  const hasColleagues = notes?.some((n) => !n.mine) ?? false
  // The clinic owner reading the record: notes are written by the clinicians
  const readOnly = useWorkspaceReadOnly()
  // Notes and edits written offline that haven't gone yet (lib/offline/outbox.ts)
  const outbox = useOutbox()
  const waitingNotes = outbox.filter((change) => change.kind === 'noteAdd' && change.meta.patientId === patientId)
  const waitingEdits = new Map(
    outbox.filter((change) => change.kind === 'noteUpdate').map((change) => [change.args.noteId as string, change] as const)
  )
  // The physio's own notes that share a visit with another of theirs: often a copy saved twice
  const sharedVisit = useMemo(() => {
    const perVisit = new Map<string, number>()
    for (const n of notes ?? []) {
      if (n.mine && n.appointmentId && canDeleteNote(n.noteType)) perVisit.set(n.appointmentId, (perVisit.get(n.appointmentId) ?? 0) + 1)
    }
    return (n: NoteRow) => Boolean(n.mine && n.appointmentId && canDeleteNote(n.noteType) && (perVisit.get(n.appointmentId) ?? 0) > 1)
  }, [notes])

  // Opened from a link (?note=<id>): unfold it, bring it into view, and open the physio's own for editing
  useEffect(() => {
    if (!focusNoteId || notes === undefined) return
    const target = notes.find((n) => n._id === focusNoteId)
    if (target) {
      setOpenIds((current) => new Set([...(current ?? (notes[0] ? [notes[0]._id] : [])), target._id]))
      setHighlightId(target._id)
      requestAnimationFrame(() => document.getElementById(`note-${target._id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
      if (target.mine) setEditing(toEditable(target))
    }
    onFocused?.()
  }, [focusNoteId, notes, onFocused])
  useEffect(() => {
    if (!highlightId) return
    const timer = setTimeout(() => setHighlightId(null), 2500)
    return () => clearTimeout(timer)
  }, [highlightId])

  return (
    <div className="space-y-5">
      {isActive && !readOnly && (
        <button
          type="button"
          onClick={onWrite}
          className="flex w-full items-center gap-3 rounded-2xl border border-dashed border-pt-line-strong bg-pt-surface px-5 py-4 text-left text-sm text-pt-muted transition-colors hover:border-pt-ink/40 hover:text-pt-ink"
        >
          <NotebookPen className="h-5 w-5" />
          Write a clinical note for today…
        </button>
      )}

      {waitingNotes.length > 0 && (
        <ol className="space-y-3" aria-label="Notes waiting to send">
          {waitingNotes.map((change) => (
            <li key={change.id}>
              <WaitingNote change={change} />
            </li>
          ))}
        </ol>
      )}

      {notes === undefined ? (
        <Skeleton className="h-40 rounded-2xl" />
      ) : notes.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<NotebookPen />}
            title="No clinical notes yet"
            description={readOnly ? 'Notes your clinicians write after each visit appear here, newest first.' : 'Notes written after each visit appear here, newest first.'}
          />
        </Panel>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2 px-1">
            <p className="min-w-0 text-xs text-pt-muted">
              {readOnly
                ? 'Written by your clinicians. Only the person who wrote a note can change or delete it, and every earlier wording is kept.'
                : hasColleagues
                  ? 'Includes notes by your clinic colleagues. Only the person who wrote a note can edit or delete it.'
                  : `${notes.length} note${notes.length === 1 ? '' : 's'}, newest first. Tap one to open it.`}
            </p>
            {notes.length > 1 && (
              <button
                type="button"
                onClick={() => setOpenIds(allOpen ? new Set() : new Set(notes.map((n) => n._id)))}
                className="shrink-0 text-xs font-semibold text-pt-ink underline-offset-2 hover:underline"
              >
                {allOpen ? 'Collapse all' : 'Expand all'}
              </button>
            )}
          </div>
          <ol className="space-y-3">
          {notes.map((note) => {
            const open = isOpen(note._id)
            const measureCount = note.measures?.length ?? 0
            const fileCount = note.attachments?.length ?? 0
            return (
            <li key={note._id} id={`note-${note._id}`} className={cn('scroll-mt-24 rounded-2xl transition-shadow duration-500', highlightId === note._id && 'ring-2 ring-pt-ink')}>
              <Panel>
                <div className={cn('p-4 sm:p-5', open && 'space-y-3')}>
                  <div className="flex items-start justify-between gap-2">
                    {/* The date and a one-line summary: tap to open or fold the note */}
                    <button
                      type="button"
                      onClick={() => toggle(note._id)}
                      aria-expanded={open}
                      className="group flex min-w-0 flex-1 items-start gap-3 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pt-ink"
                    >
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-pt-sunken text-pt-muted transition group-hover:text-pt-ink">
                        <ChevronDown className={cn('h-3.5 w-3.5 transition-transform duration-200', open ? 'rotate-0' : '-rotate-90')} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-pt-ink">{format(note.sessionDate, 'EEE d MMM yyyy')}</span>
                        {/* Under the date, so on a phone it doesn't squeeze the date to a sliver */}
                        {waitingEdits.has(note._id) && (
                          <span className="mt-1 block">
                            <StatusBadge tone={waitingEdits.get(note._id)?.status === 'pending' ? 'amber' : 'rose'}>
                              {waitingEdits.get(note._id)?.status === 'pending' ? 'Your edit is waiting to send' : 'Your edit needs a look'}
                            </StatusBadge>
                          </span>
                        )}
                        {sharedVisit(note) && (
                          <span className="mt-1 block">
                            <StatusBadge tone="amber">Same visit as another of your notes</StatusBadge>
                          </span>
                        )}
                        {(!note.mine || note.editedAt || note.aiAssisted || writtenLater(note)) && (
                          <span className="block text-xs text-pt-muted">
                            {[
                              note.mine ? null : `By ${note.authorName}`,
                              // A visit documented afterwards: dated to the visit, written later
                              writtenLater(note) ? `Written later, ${format(note.writtenAt!, 'd MMM yyyy')}` : null,
                              note.aiAssisted ? 'Drafted with Rehabify Scribe, signed by the physio' : null,
                              note.editedAt ? `Edited ${format(note.editedAt, 'd MMM yyyy, HH:mm')}` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        )}
                        {!open && (
                          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="line-clamp-1 min-w-0 text-sm text-pt-ink/80">{noteSummary(note)}</span>
                            {measureCount > 0 && (
                              <span className="inline-flex items-center gap-1 text-xs text-pt-muted">
                                <Ruler className="h-3 w-3" /> {measureCount} measure{measureCount === 1 ? '' : 's'}
                              </span>
                            )}
                            {note.voiceNote && (
                              <span className="inline-flex items-center gap-1 text-xs text-pt-muted">
                                <Mic className="h-3 w-3" /> Voice note
                              </span>
                            )}
                            {fileCount > 0 && (
                              <span className="inline-flex items-center gap-1 text-xs text-pt-muted">
                                <Paperclip className="h-3 w-3" /> {fileCount}
                              </span>
                            )}
                          </span>
                        )}
                      </span>
                    </button>
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                      <StatusBadge tone={note.noteType === 'discharge_summary' ? 'violet' : 'teal'}>{NOTE_TYPE_LABELS[note.noteType] ?? 'Note'}</StatusBadge>
                      {note.revisionCount > 0 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-10 gap-1.5 px-2.5 text-pt-muted hover:text-pt-ink"
                          onClick={() => setHistoryId(note._id)}
                        >
                          <History className="h-3.5 w-3.5" />
                          History ({note.revisionCount})
                        </Button>
                      )}
                      {/* Only the author edits, shares or deletes; colleagues' notes are read-only */}
                      {note.mine && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className={cn('h-10 gap-1.5 px-2.5', note.sharedWithPatientAt ? 'text-pt-ink' : 'text-pt-muted hover:text-pt-ink')}
                          onClick={() => setSharing({ _id: note._id, sharedWithPatientAt: note.sharedWithPatientAt ?? null, patientMessage: note.patientMessage ?? null })}
                        >
                          <Share2 className="h-3.5 w-3.5" />
                          {note.sharedWithPatientAt ? 'Shared' : 'Share'}
                        </Button>
                      )}
                      {note.mine && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-10 gap-1.5 px-2.5 text-pt-muted hover:text-pt-ink"
                          onClick={() => setEditing(toEditable(note))}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                      )}
                      {note.mine && canDeleteNote(note.noteType) && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label="Delete note"
                          title="Delete note"
                          className="h-10 w-10 px-0 text-pt-muted hover:bg-pt-rose-bg hover:text-pt-rose-fg"
                          onClick={() => setDeletingId(note._id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                  {open && (
                    <div className="space-y-3 border-t border-pt-line pt-3 sm:pl-10">
                      <dl className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        {(
                          [
                            ['Subjective', note.subjectiveAssessment],
                            ['Objective', note.objectiveAssessment],
                            ['Assessment', note.diagnosis],
                            ['Goals', note.goals],
                            [note.noteType === 'discharge_summary' ? 'Summary' : 'Treatment', note.treatmentAdministered],
                            [note.noteType === 'discharge_summary' ? 'Home advice' : 'Plan', note.planForNextSession],
                          ] as const
                        )
                          .map(([label, text]) => [label, filledText(text)] as const)
                          .filter(([, text]) => Boolean(text))
                          .map(([label, text]) => (
                            <div key={label}>
                              <dt className="text-[11px] font-semibold uppercase tracking-wider text-pt-faint">{label}</dt>
                              <dd className="mt-0.5 whitespace-pre-line text-sm text-pt-ink">{text}</dd>
                            </div>
                          ))}
                      </dl>
                      {measureCount > 0 && (
                        <div>
                          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-pt-faint">Measures</p>
                          <MeasureList measures={note.measures} previous={previousBySeries(measured ?? notes, note.sessionDate, note._id)} />
                        </div>
                      )}
                      <NoteMediaView voiceNote={note.voiceNote} attachments={note.attachments} />
                    </div>
                  )}
                </div>
              </Panel>
            </li>
            )
          })}
          {hasOlder && (
            <li className="flex justify-center pt-1">
              <Button
                variant="outline"
                className={cn(secondaryButtonClass, 'h-10 rounded-xl')}
                disabled={loadingOlder}
                onClick={() => setShown((n) => n + NOTES_PAGE)}
              >
                {loadingOlder && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Show older notes
              </Button>
            </li>
          )}
          </ol>
        </div>
      )}

      <NoteDrawer workspace={workspace} note={editing} open={editing !== null} onOpenChange={(open) => !open && setEditing(null)} />
      <NoteHistoryDrawer noteId={historyId} open={historyId !== null} onOpenChange={(open) => !open && setHistoryId(null)} />
      <DeleteNoteDialog noteId={deletingId} patientId={patientId} onOpenChange={(open) => !open && setDeletingId(null)} />
      <ShareNoteDialog note={sharing} onOpenChange={(open) => !open && setSharing(null)} />
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Check-ins
// ─────────────────────────────────────────────────────────────────────────────

/** What the patient reported while doing their home programme: pain, difficulty and notes. */
function ExerciseLogsPanel({ logs }: { logs: ExerciseLog[] }) {
  const markReviewed = useMutation(markExerciseLogReviewedRef)
  const readOnly = useWorkspaceReadOnly()
  if (logs.length === 0) return null
  return (
    <Panel title="Home exercise logs" description="Pain and notes the patient gave after each exercise in their programme">
      <ul className="divide-y divide-black/[0.04] dark:divide-white/[0.05]">
        {logs.map((log) => {
          const highPain = log.painScore !== null && log.painScore >= HIGH_PAIN
          return (
            <li key={log._id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {log.painScore !== null && <PainPill score={log.painScore} />}
                  {log.difficulty && <StatusBadge>{DIFFICULTY_LABELS[log.difficulty]}</StatusBadge>}
                  <span className="truncate text-sm font-medium text-rh-ink dark:text-white">{log.exerciseName}</span>
                </div>
                {log.note && <p className="text-sm text-neutral-600 dark:text-neutral-300">“{log.note}”</p>}
                <p className="text-xs text-neutral-400">
                  {format(log.createdAt, 'EEE d MMM, h:mm a')} · {log.programTitle}
                  {log.source === 'link' ? ' · from the WhatsApp link' : ''}
                </p>
              </div>
              {highPain &&
                (log.reviewedAt ? (
                  <span className="inline-flex shrink-0 items-center text-xs text-neutral-400">
                    <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                    Reviewed
                  </span>
                ) : readOnly ? (
                  <StatusBadge tone="ink">Not reviewed yet</StatusBadge>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0 rounded-xl"
                    onClick={() => markReviewed({ logId: log._id }).catch((error: unknown) => toast.error(programError(error, 'Couldn’t update. Please try again.')))}
                  >
                    Mark reviewed
                  </Button>
                ))}
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}

export function CheckInsTab({ workspace }: { workspace: Workspace }) {
  const markReviewed = useMutation(markCheckInReviewedRef)
  const readOnly = useWorkspaceReadOnly()
  const checkIns = workspace.checkIns
  const exerciseLogs = workspace.exerciseLogs ?? []
  const points = useMemo(() => checkIns.slice(0, 14).reverse(), [checkIns])

  if (checkIns.length === 0) {
    return (
      <div className="space-y-5">
        <Panel>
          <EmptyState
            icon={<HeartPulse />}
            title="No check-ins yet"
            description="Patients check in from their Rehabify home screen: pain, how daily activities feel, mood and whether they did their exercises."
          />
        </Panel>
        <ExerciseLogsPanel logs={exerciseLogs} />
      </div>
    )
  }

  const max = 10
  return (
    <div className="space-y-5">
      <Panel title="Pain over time" description="Lower is better">
        <div className="flex h-40 items-end gap-1.5 px-5 pb-5 pt-4" role="img" aria-label="Pain score for each recent check-in">
          {points.map((c) => (
            <div key={c._id} className="flex flex-1 flex-col items-center gap-1.5">
              <span className="text-[10px] tabular-nums text-neutral-400">{c.painScore}</span>
              <div
                className={cn(
                  'w-full max-w-8 rounded-t-lg rounded-b-sm transition-all',
                  c.painScore >= 7 ? 'bg-pt-rose-fg/70' : c.painScore >= 4 ? 'bg-pt-ink/30' : 'bg-pt-accent/70'
                )}
                style={{ height: `${Math.max(6, (c.painScore / max) * 100)}%` }}
              />
              <span className="text-[10px] text-neutral-400">{format(c.createdAt, 'd/M')}</span>
            </div>
          ))}
        </div>
      </Panel>

      <Panel title="All check-ins">
        <ul className="divide-y divide-black/[0.04] dark:divide-white/[0.05]">
          {checkIns.map((c) => (
            <li key={c._id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <PainPill score={c.painScore} />
                  {c.mood && <StatusBadge>Mood: {MOOD_LABELS[c.mood]}</StatusBadge>}
                  <StatusBadge tone={c.exercisesDone === 'all' ? 'green' : c.exercisesDone === 'some' ? 'neutral' : 'rose'}>
                    {EXERCISES_LABELS[c.exercisesDone]}
                  </StatusBadge>
                  {c.flagged && (
                    <StatusBadge tone="red">
                      <AlertTriangle className="mr-1 h-3 w-3" />
                      {c.flagReason ?? 'Flagged'}
                    </StatusBadge>
                  )}
                </div>
                {c.note && <p className="text-sm text-neutral-600 dark:text-neutral-300">“{c.note}”</p>}
                <p className="text-xs text-neutral-400">
                  {format(c.createdAt, 'EEE d MMM, h:mm a')}
                  {c.functionScore !== undefined ? ` · daily activities ${c.functionScore}/10` : ''}
                </p>
              </div>
              {c.flagged &&
                (c.reviewedAt ? (
                  <span className="inline-flex shrink-0 items-center text-xs text-neutral-400">
                    <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                    Reviewed
                  </span>
                ) : readOnly ? (
                  <StatusBadge tone="ink">Not reviewed yet</StatusBadge>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0 rounded-xl"
                    onClick={() => markReviewed({ checkInId: c._id }).catch((error: unknown) => toast.error(programError(error, 'Couldn’t update. Please try again.')))}
                  >
                    Mark reviewed
                  </Button>
                ))}
            </li>
          ))}
        </ul>
      </Panel>

      <ExerciseLogsPanel logs={exerciseLogs} />
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Files
// ─────────────────────────────────────────────────────────────────────────────

export function FilesTab({ workspace }: { workspace: Workspace }) {
  const files = useQuery(getPatientDocumentsRef, { patientUserId: workspace.patient._id }) as ManagedDocument[] | undefined
  const attach = useMutation(attachPatientFileRef)
  const { uploadFile } = useFileUpload()
  const isActive = workspace.episode.status === 'active'

  // One file into storage, then onto the patient's record (DocumentManager adds several in turn)
  const uploadOne = async (file: File, documentType: DocumentType) => {
    const result = await uploadFile(file)
    if (!result?.storageId) throw new Error('Upload failed')
    await attach({
      patientId: workspace.patient._id,
      storageId: result.storageId as Id<'_storage'>,
      fileName: file.name,
      fileSize: file.size,
      contentType: file.type || 'application/octet-stream',
      documentType,
    })
  }

  return (
    <DocumentManager
      documents={files}
      uploadOne={isActive ? uploadOne : undefined}
      accept="application/pdf,image/*"
      uploadHint="PDF or photo, up to 15 MB each. You can pick several."
      defaultType="referralLetter"
      title="Files"
      description="Referral letters, scans and reports"
    />
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Payments
// ─────────────────────────────────────────────────────────────────────────────

type Invoice = {
  _id: Id<'invoices'>
  invoiceNumber: string
  patientId: Id<'users'>
  /** For a Rehabify Care invoice this is the physio's payout, never what the patient paid */
  totalAmount: number
  paidAmount?: number
  rehabifyCare?: boolean
  status: string
  issueDate: number
  dueDate: number
  isOverdue: boolean
}

function invoiceBadge(invoice: Invoice) {
  if (invoice.status === 'paid') return <StatusBadge tone="green">Paid</StatusBadge>
  if (invoice.status === 'void') return <StatusBadge>Void</StatusBadge>
  if (invoice.isOverdue) return <StatusBadge tone="red">Overdue</StatusBadge>
  if (invoice.status === 'partial_payment') return <StatusBadge tone="blue">Part paid</StatusBadge>
  return <StatusBadge tone="teal">Waiting</StatusBadge>
}

export function PaymentsTab({ workspace, onRequest }: { workspace: Workspace; onRequest: () => void }) {
  // Just this patient's invoices (not the physio's whole billing list)
  const invoices = useQuery(getMyInvoicesRef, { patientId: workspace.patient._id, limit: 200 }) as Invoice[] | undefined
  const createLink = useAction(createPhysioPaymentLinkRef)
  const recordPayment = useMutation(recordPaymentRef)
  const [busyId, setBusyId] = useState<string | null>(null)
  // Outside Nigeria there are no payment links: the patient pays the physio, who records it here
  const online = practiceDisplay().onlinePayments
  // Rehabify Care invoices show the physio's payout, never the patient's price (server-side)
  const mine = (invoices ?? []).filter((i) => i.patientId === workspace.patient._id)
  const isActive = workspace.episode.status === 'active'

  const sendLink = async (invoice: Invoice, email: boolean) => {
    setBusyId(invoice._id)
    try {
      const result = await createLink({ invoiceId: invoice._id, emailPatient: email })
      if (!email) {
        await navigator.clipboard.writeText(result.paymentLink)
        toast.success('Payment link copied', { description: 'Paste it into WhatsApp or a text message.' })
      } else {
        toast.success(result.emailed ? 'Payment link emailed' : 'Link ready, but this patient has no email on file')
      }
    } catch (error) {
      toast.error(programError(error, 'Couldn’t create the payment link. Please try again.'))
    } finally {
      setBusyId(null)
    }
  }

  const recordPaid = async (invoice: Invoice) => {
    const remainingKobo = Math.max(0, invoice.totalAmount - (invoice.paidAmount ?? 0))
    const ok = window.confirm(
      `Record ${formatNaira(remainingKobo / 100)} as paid to you? Only do this once the money has reached you. The patient will see the invoice as paid.`
    )
    if (!ok) return
    setBusyId(invoice._id)
    try {
      await recordPayment({
        invoiceId: invoice._id,
        paymentAmount: remainingKobo,
        paymentMethod: 'paid_directly',
        paymentReference: `MANUAL-${Date.now()}`,
        notes: 'Recorded from the patient record',
      })
      toast.success('Payment recorded')
    } catch (error) {
      toast.error(programError(error, 'Couldn’t record the payment. Please try again.'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4">
        <div className="rounded-3xl border border-pt-line bg-pt-surface p-5 shadow-pt dark:shadow-none">
          <p className="flex items-center gap-1 text-[13px] font-medium text-pt-muted">
            Waiting for payment
            <InfoTip>
              {online
                ? 'Invoices sent to this patient that aren’t paid yet. Send the pay link again from the list below.'
                : 'Invoices sent to this patient that aren’t paid yet. Record each one when they pay you.'}
            </InfoTip>
          </p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-pt-ink">{formatNaira(workspace.payments.unpaidKobo / 100)}</p>
          <p className="text-xs text-pt-muted">{workspace.payments.unpaidCount} invoice{workspace.payments.unpaidCount === 1 ? '' : 's'}</p>
        </div>
        <div className="rounded-3xl border border-pt-line bg-pt-surface p-5 shadow-pt dark:shadow-none">
          <p className="text-[13px] font-medium text-pt-muted">Paid</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-pt-green-fg">{formatNaira(workspace.payments.paidKobo / 100)}</p>
          <p className="text-xs text-pt-muted">to you, for this patient</p>
        </div>
      </div>

      <Panel
        title="Invoices"
        actions={
          isActive && (
            <div className="flex flex-wrap gap-2">
              {/* A clinic's patients are billed by the clinic */}
              {!workspace.careTeam && <RecordPaymentReceived patientId={workspace.patient._id} patientName={workspace.patient.firstName ?? undefined} />}
              <Button size="sm" className={primaryButtonClass} onClick={onRequest}>
                <Plus className="mr-1.5 h-4 w-4" />
                Request payment
              </Button>
            </div>
          )
        }
      >
        {invoices === undefined ? (
          <div className="p-5">
            <Skeleton className="h-12 rounded-xl" />
          </div>
        ) : mine.length === 0 ? (
          <EmptyState icon={<Receipt />} title="No invoices for this patient" description={online ? 'Request a payment and they can pay by card, transfer or USSD.' : 'Request a payment, then record it when they pay you.'} />
        ) : (
          <ul className="divide-y divide-black/[0.04] dark:divide-white/[0.05]">
            {mine.map((invoice) => {
              const unpaid = invoice.status !== 'paid' && invoice.status !== 'void'
              return (
                <li key={invoice._id} className="flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold tabular-nums text-rh-ink dark:text-white">{formatNaira(invoice.totalAmount / 100)}</p>
                      {invoiceBadge(invoice)}
                    </div>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      {invoice.rehabifyCare && 'Your payout · Paid through Rehabify · '}#{invoice.invoiceNumber} · issued {Number.isFinite(invoice.issueDate) ? formatDistanceToNow(invoice.issueDate, { addSuffix: true }) : '—'} · due {Number.isFinite(invoice.dueDate) ? format(invoice.dueDate, 'd MMM') : '—'}
                    </p>
                  </div>
                  {unpaid && !online && !invoice.rehabifyCare && (
                    <div className="flex shrink-0 gap-2">
                      <Button size="sm" className={cn(secondaryButtonClass, 'h-9')} disabled={busyId === invoice._id} onClick={() => void recordPaid(invoice)}>
                        {busyId === invoice._id ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Receipt className="mr-1.5 h-3.5 w-3.5" />}
                        Record payment
                      </Button>
                    </div>
                  )}
                  {unpaid && online && (
                    <div className="flex shrink-0 gap-2">
                      <Button size="sm" className={cn(secondaryButtonClass, 'h-9')} disabled={busyId === invoice._id} onClick={() => sendLink(invoice, false)}>
                        <Copy className="mr-1.5 h-3.5 w-3.5" />
                        Copy pay link
                      </Button>
                      <Button size="sm" className={cn(secondaryButtonClass, 'h-9')} disabled={busyId === invoice._id} onClick={() => sendLink(invoice, true)}>
                        {busyId === invoice._id ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Mail className="mr-1.5 h-3.5 w-3.5" />}
                        Email link
                      </Button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Panel>

    </div>
  )
}
