'use client'

/**
 * Sharing a visit note with the patient, by the physio who wrote it (visitNotesShared.ts). The
 * patient sees the assessment, goals, treatment and plan, with an optional message, under
 * Records › From your physio. It can be stopped at any time.
 */
import { useEffect, useState } from 'react'
import { useMutation } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { toast } from 'sonner'
import { Loader2 } from '@/components/icons'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { programError } from '@/components/exercise-programs/errors'
import { useOnline } from '@/lib/offline/session'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'
import { primaryButtonClass, secondaryButtonClass } from '@/components/physio/ui'
import type { Id } from '@/convex/_generated/dataModel'

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const setSharedRef = makeFunctionReference<'mutation', { noteId: Id<'sessionLogs'>; shared: boolean; message?: string }, { shared: boolean }>(
  'visitNotesShared:setNoteShared'
)

export type ShareableNote = { _id: string; sharedWithPatientAt: number | null; patientMessage: string | null }

export function ShareNoteDialog({ note, onOpenChange }: { note: ShareableNote | null; onOpenChange: (open: boolean) => void }) {
  const setShared = useMutation(setSharedRef)
  const online = useOnline()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => setMessage(note?.patientMessage ?? ''), [note])
  const shared = Boolean(note?.sharedWithPatientAt)

  const save = async (share: boolean) => {
    if (!note) return
    setBusy(true)
    try {
      await setShared({ noteId: note._id as Id<'sessionLogs'>, shared: share, message: share ? message : undefined })
      playSound('success')
      toast.success(share ? (shared ? 'Message updated' : 'Shared with the patient') : 'No longer shared')
      onOpenChange(false)
    } catch (error) {
      playSound('error')
      toast.error(programError(error, 'Couldn’t change that. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AlertDialog open={note !== null} onOpenChange={(open) => !busy && onOpenChange(open)}>
      <AlertDialogContent className="rounded-2xl border-pt-line bg-pt-surface text-pt-ink">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-pt-ink">{shared ? 'Shared with the patient' : 'Share this note with the patient?'}</AlertDialogTitle>
          <AlertDialogDescription className="text-pt-muted">
            They’ll see the assessment, goals, treatment and plan in their Records, not the subjective or objective notes. Later edits show to them too.
            {!online && ' You’re offline: connect to the internet first.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium text-pt-ink">A message for them (optional)</span>
          <textarea
            rows={3}
            maxLength={1000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="e.g. Great progress today. Keep up the exercises twice a day."
            className="w-full rounded-xl border border-pt-line-strong bg-pt-surface p-3 text-sm text-pt-ink placeholder:text-pt-faint"
          />
        </label>
        <AlertDialogFooter>
          {shared ? (
            <AlertDialogCancel
              disabled={busy || !online}
              className={cn(secondaryButtonClass, 'h-11 sm:h-10')}
              onClick={(event) => {
                event.preventDefault()
                void save(false)
              }}
            >
              Stop sharing
            </AlertDialogCancel>
          ) : (
            <AlertDialogCancel disabled={busy} className={cn(secondaryButtonClass, 'h-11 sm:h-10')}>
              Not now
            </AlertDialogCancel>
          )}
          <AlertDialogAction
            disabled={busy || !online}
            className={cn(primaryButtonClass, 'h-11 sm:h-10')}
            onClick={(event) => {
              event.preventDefault()
              void save(true)
            }}
          >
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {shared ? 'Save message' : 'Share'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
