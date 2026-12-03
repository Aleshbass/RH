'use client'

/**
 * Deleting a clinical note, by the physio who wrote it (physioCare.deleteClinicalNote), e.g. a
 * copy saved twice. Asks first, then offers Undo. The note leaves the record for everyone but is
 * kept for the clinical record; the visit stays as it was. Used on the Notes tab and in the note
 * drawer. Needs a connection: deleting isn't kept on the phone for later.
 */
import { useState } from 'react'
import { useUser } from '@clerk/nextjs'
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
import { clearNoteDraft } from '@/components/physio/notes/draftStore'
import { isEditableNoteType } from '@/components/physio/notes/progress'
import { useMutationUntyped } from '@/lib/convexUntyped'
import { useOnline } from '@/lib/offline/session'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'
import { secondaryButtonClass } from '@/components/physio/ui'
import { workspaceApi } from './shared'

/** Visit notes can be deleted; discharge summaries and follow-up calls stay (the server checks too). */
export const canDeleteNote = (noteType: string) => isEditableNoteType(noteType)

export function DeleteNoteDialog({
  noteId,
  patientId,
  onOpenChange,
  onDeleted,
}: {
  /** The note to delete; null keeps the dialog closed */
  noteId: string | null
  patientId: string
  onOpenChange: (open: boolean) => void
  /** After it's deleted, e.g. to close the drawer it was opened from */
  onDeleted?: () => void
}) {
  const remove = useMutationUntyped(workspaceApi.physioCare.deleteClinicalNote)
  const restore = useMutationUntyped(workspaceApi.physioCare.restoreClinicalNote)
  const { user } = useUser()
  const online = useOnline()
  const [busy, setBusy] = useState(false)

  const confirm = async () => {
    if (!noteId) return
    setBusy(true)
    try {
      await remove({ noteId })
      // An unsaved edit of it in this browser would only bring it back to mind
      if (user?.id) clearNoteDraft(user.id, patientId, noteId)
      playSound('success')
      onOpenChange(false)
      onDeleted?.()
      toast.success('Note deleted', {
        action: {
          label: 'Undo',
          onClick: () => {
            restore({ noteId })
              .then(() => toast.success('Note restored'))
              .catch((error: unknown) => toast.error(programError(error, 'Couldn’t bring the note back. Please try again.')))
          },
        },
      })
    } catch (error) {
      playSound('error')
      toast.error(programError(error, 'Couldn’t delete the note. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AlertDialog open={noteId !== null} onOpenChange={(open) => !busy && onOpenChange(open)}>
      <AlertDialogContent className="rounded-2xl border-pt-line bg-pt-surface text-pt-ink">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-pt-ink">Delete this note?</AlertDialogTitle>
          <AlertDialogDescription className="text-pt-muted">
            It’s removed from the record for you, your clinic and the patient. Use this for a copy saved twice or a note on the wrong patient.
            {!online && ' You’re offline: connect to the internet to delete it.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy} className={cn(secondaryButtonClass, 'h-11 sm:h-10')}>
            Keep it
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={busy || !online}
            className="h-11 rounded-xl bg-pt-rose-fg text-pt-surface hover:bg-pt-rose-fg/90 sm:h-10"
            onClick={(event) => {
              // Stays open until the server answers
              event.preventDefault()
              void confirm()
            }}
          >
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Delete note
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
