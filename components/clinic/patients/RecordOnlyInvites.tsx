'use client'

import { useState } from 'react'
import { useMutation } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { ConvexError } from 'convex/values'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Loader2, Send } from '@/components/icons'
import { primaryButtonClass } from '@/components/clinic/ui'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const sendAllRef = makeFunctionReference<
  'mutation',
  Record<string, never>,
  { invited: number; noContact: number; more: boolean; joyOn: boolean }
>('clinicTools:sendRecordOnlyInvites')

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * Above the Record only filter: invite every record-only patient in one go (convex
 * clinicTools.sendRecordOnlyInvites), after a confirm. Each gets what "Invite patient" sends:
 * Joy's WhatsApp hello and their email invite when they have an email.
 */
export function RecordOnlyInvites({ count, allowed }: { count: number; allowed: () => boolean }) {
  const sendAll = useMutation(sendAllRef)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  if (count === 0) return null

  const run = async () => {
    setBusy(true)
    let total = 0
    try {
      let result = await sendAll({})
      total += result.invited
      // 100 at a time; the ones sent drop out, so each call reaches further
      for (let round = 0; result.more && result.invited > 0 && round < 30; round++) {
        result = await sendAll({})
        total += result.invited
      }
      setConfirming(false)
      if (total > 0) {
        playSound('success')
        toast.success(`${plural(total, 'invite')} sent`, {
          description: result.joyOn
            ? 'Joy says hello on WhatsApp between 8am and 8pm; a long list can take a few days. Email invites go now.'
            : 'Email invites go now. Joy invites are off in your clinic settings.',
          duration: 10000,
        })
      }
      if (result.noContact > 0) {
        toast.info(`${plural(result.noContact, 'patient')} still Record only`, {
          description: result.joyOn
            ? 'They have no phone number or email. Add one under Edit details, or send their link from their record.'
            : 'They have no email, and Joy invites are off in your clinic settings. Send their link from their record.',
          duration: 12000,
        })
      }
    } catch (error) {
      toast.error(error instanceof ConvexError && typeof error.data === 'string' ? error.data : 'Couldn’t send the invites. Try again.', {
        description: total > 0 ? `${plural(total, 'invite')} went before it stopped.` : undefined,
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-pt-line bg-pt-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 text-sm">
        <p className="font-medium text-pt-ink">
          {plural(count, 'patient is', 'patients are')} Record only. Nothing has been sent to them yet.
        </p>
        <p className="text-xs text-pt-muted">
          {confirming
            ? 'Each gets Joy’s hello on WhatsApp and an email invite if they have an email. Joy, their home programme and messages switch on as each one accepts.'
            : 'Invite them one by one from their records, or all at once.'}
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        {confirming && (
          <Button type="button" variant="outline" size="sm" className="h-9" disabled={busy} onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          disabled={busy}
          className={cn(primaryButtonClass, 'h-9')}
          onClick={() => {
            if (!confirming) {
              if (allowed()) setConfirming(true)
              return
            }
            void run()
          }}
        >
          {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1.5 h-3.5 w-3.5" />}
          {confirming ? `Send ${plural(count, 'invite')}` : 'Send invites to all'}
        </Button>
      </div>
    </div>
  )
}
