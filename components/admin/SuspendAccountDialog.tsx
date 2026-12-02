'use client'

/**
 * Suspend or reinstate someone's account (convex/adminAccountSuspend.ts). Unlike Delete, nothing is
 * erased and it can be undone: suspended, they can't sign in, a physio leaves search and booking,
 * and a clinic owner's clinic is paused with them (the team keeps read-only access). Reinstating
 * undoes all of it.
 */
import { useEffect, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { ConfirmDialog } from '@/components/admin/ui'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/components/partners/portal/shared'
import { playSound } from '@/lib/sounds'

type SuspendInfo = {
  name: string
  role: string | null
  isMe: boolean
  isAdmin: boolean
  deleted: boolean
  hasLogin: boolean
  suspended: { at: number; reason: string | null; by: string | null } | null
  clinics: { id: string; name: string; suspended: boolean; suspendedWithOwner: boolean; teamCount: number }[]
} | null

// makeFunctionReference keeps the admin pages clear of the generated api types (TS2589)
const infoRef = makeFunctionReference<'query', { userId: Id<'users'> }, SuspendInfo>('adminAccountSuspend:adminSuspendInfo')
const suspendRef = makeFunctionReference<'mutation', { userId: Id<'users'>; reason?: string }, { clinicsSuspended: string[] }>(
  'adminAccountSuspend:adminSuspendAccount'
)
const reinstateRef = makeFunctionReference<'mutation', { userId: Id<'users'> }, { clinicsReactivated: string[] }>(
  'adminAccountSuspend:adminReinstateAccount'
)

const list = (names: string[]) => names.join(', ')

export function SuspendAccountDialog({
  userId,
  open,
  onOpenChange,
}: {
  userId: Id<'users'>
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const info = useQuery(infoRef, open ? { userId } : 'skip')
  const suspend = useMutation(suspendRef)
  const reinstate = useMutation(reinstateRef)
  const [reason, setReason] = useState('')

  useEffect(() => {
    if (!open) setReason('')
  }, [open])

  const reinstating = Boolean(info?.suspended)
  const blocker = !info
    ? null
    : info.isMe
      ? "You can't suspend your own account."
      : info.isAdmin
        ? 'Admin accounts can’t be suspended here. Change their role first.'
        : info.deleted
          ? 'This account has been deleted.'
          : null
  const physio = info?.role === 'physiotherapist'

  const confirm = async () => {
    if (!info) return
    try {
      if (reinstating) {
        const result = await reinstate({ userId })
        playSound('success')
        toast.success(`${info.name} is active again`, {
          description: result.clinicsReactivated.length ? `${list(result.clinicsReactivated)} ${result.clinicsReactivated.length === 1 ? 'is' : 'are'} active again too.` : undefined,
        })
      } else {
        const result = await suspend({ userId, reason: reason.trim() || undefined })
        playSound('reject')
        toast.success(`${info.name} is suspended`, {
          description: result.clinicsSuspended.length ? `${list(result.clinicsSuspended)} ${result.clinicsSuspended.length === 1 ? 'is' : 'are'} paused with them.` : 'Reinstate them here any time.',
        })
      }
    } catch (error) {
      toast.error(reinstating ? 'Could not reinstate this account' : 'Could not suspend this account', {
        description: errorMessage(error, 'Please try again.'),
      })
      throw error
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={info ? `${reinstating ? 'Reinstate' : 'Suspend'} ${info.name}?` : 'Suspend this account?'}
      description={reinstating ? 'Everything works for them again.' : 'Nothing is deleted, and you can reinstate them here any time.'}
      confirmLabel={reinstating ? 'Reinstate account' : 'Suspend account'}
      destructive={!reinstating}
      confirmDisabled={!info || Boolean(blocker)}
      onConfirm={confirm}
    >
      {info === undefined ? (
        <p className="text-sm text-neutral-500">Checking this account…</p>
      ) : info === null ? (
        <p className="text-sm text-neutral-500">This account no longer exists.</p>
      ) : blocker ? (
        <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">{blocker}</p>
      ) : reinstating ? (
        <div className="space-y-3 text-sm">
          <p className="text-neutral-600 dark:text-white/70">
            Suspended {format(info.suspended!.at, 'd MMM yyyy, HH:mm')}
            {info.suspended!.by ? ` by ${info.suspended!.by}` : ''}
            {info.suspended!.reason ? `: “${info.suspended!.reason}”` : '.'}
          </p>
          <ul className="list-disc space-y-1 pl-5 text-neutral-600 dark:text-white/70">
            <li>They can sign in again{info.hasLogin ? '' : ' (this account has no sign-in of its own)'}.</li>
            {physio && <li>Patients can find and book them again, if their profile is otherwise ready.</li>}
            {info.clinics.map((clinic) =>
              clinic.suspendedWithOwner ? (
                <li key={clinic.id}>{clinic.name} becomes active again.</li>
              ) : clinic.suspended ? (
                <li key={clinic.id}>{clinic.name} stays suspended (it was suspended on its own; reactivate it on its clinic page).</li>
              ) : null
            )}
          </ul>
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          <div>
            <p className="font-semibold text-rh-ink dark:text-white">What happens</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-neutral-600 dark:text-white/70">
              <li>They can’t sign in, and any open session ends.</li>
              {physio && <li>They leave search and booking; their patients’ records stay as they are.</li>}
              {info.clinics.map((clinic) => (
                <li key={clinic.id}>
                  {clinic.name} {clinic.suspended ? 'is already suspended and stays so' : 'is paused with them'}
                  {clinic.teamCount > 0 ? `; its ${clinic.teamCount} team member${clinic.teamCount === 1 ? '' : 's'} keep read-only access` : ''}.
                </li>
              ))}
              <li>Nothing is deleted. Reinstate them here to undo all of it.</li>
            </ul>
          </div>
          <label className="block">
            <span className="text-xs font-semibold text-neutral-500 dark:text-white/60">Reason (for the audit log, optional)</span>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} className="mt-1 rounded-xl" />
          </label>
        </div>
      )}
    </ConfirmDialog>
  )
}
