'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { WhatsApp } from '@/components/icons'
import { cn } from '@/lib/utils'

export type JoyInviteStatus =
  | { state: 'connected' }
  | { state: 'scheduled'; sendAt: number }
  | { state: 'sent'; sentAt: number }
  | { state: 'declined'; at: number }
  | { state: 'number_in_use' }
  | { state: 'declined_before' }
  | { state: 'none' }

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const statusRef = makeFunctionReference<'query', { patientId: Id<'users'> }, JoyInviteStatus | null>('joyAutoInvite:patientJoyStatus')
const cancelRef = makeFunctionReference<'mutation', { patientId: Id<'users'> }, { cancelled: number }>('joyAutoInvite:cancelJoyInvite')

const TONES = {
  green: 'bg-rh-honeydew text-rh-ink dark:bg-rh-lime/15 dark:text-rh-lime',
  waiting: 'bg-neutral-100 text-neutral-700 dark:bg-white/10 dark:text-neutral-300',
  warning: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
} as const

function label(status: JoyInviteStatus): { text: string; tone: keyof typeof TONES; title: string } | null {
  switch (status.state) {
    case 'connected':
      return { text: 'On Joy', tone: 'green', title: 'Gets exercises, reminders and visit times from Joy on WhatsApp' }
    case 'scheduled':
      return {
        text: `Joy says hello ${format(status.sendAt, 'd MMM, h:mm a')}`,
        tone: 'waiting',
        title: 'Joy will message them on WhatsApp. They reply YES to connect.',
      }
    case 'sent':
      return {
        text: `Joy invite sent ${format(status.sentAt, 'd MMM')}`,
        tone: 'waiting',
        title: 'Waiting for them to reply YES on WhatsApp',
      }
    case 'declined':
      return {
        text: 'Check their number',
        tone: 'warning',
        title: 'Joy messaged this number, and the person on it said they’re not this patient. Correct the number and Joy will try the new one.',
      }
    case 'number_in_use':
      return {
        text: 'Number on Joy for someone else',
        tone: 'warning',
        title: 'This WhatsApp number already gets Joy for another patient. Add them under Family and caregivers instead.',
      }
    case 'declined_before':
      return { text: 'Asked not to get Joy', tone: 'warning', title: 'The person on this number asked Joy not to message them.' }
    default:
      return null
  }
}

/**
 * Under "Send <name> their link", right after adding: Joy will say hello too, with "Don't send".
 * Nothing when no invite is planned (switched off, or they're on Joy already).
 */
export function JoyInviteNote({ patientId, firstName }: { patientId: string; firstName: string }) {
  const status = useQuery(statusRef, { patientId: patientId as Id<'users'> })
  const cancel = useMutation(cancelRef)
  const [stopped, setStopped] = useState(false)
  if (!status || status.state !== 'scheduled' || stopped) return null
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-pt-line bg-pt-sunken px-3 py-2.5 text-sm text-pt-muted">
      <WhatsApp className="mt-0.5 h-4 w-4 shrink-0 text-pt-ink" aria-hidden />
      <p className="min-w-0">
        Joy will also say hello to {firstName} on WhatsApp at {format(status.sendAt, 'h:mm a')}
        {new Date(status.sendAt).toDateString() !== new Date().toDateString() ? ` on ${format(status.sendAt, 'EEE d MMM')}` : ''}. They
        reply YES to get exercises and reminders there.{' '}
        <button
          type="button"
          className="font-semibold text-pt-ink underline underline-offset-2 hover:opacity-80"
          onClick={() => {
            setStopped(true)
            void cancel({ patientId: patientId as Id<'users'> }).catch(() => {
              setStopped(false)
              toast.error('Couldn’t stop it. Try again.')
            })
          }}
        >
          Don’t send
        </button>
      </p>
    </div>
  )
}

/**
 * Joy on the patient's record: "On Joy", "Joy says hello 1 Dec, 10:42 AM" (with "Don't send"
 * during the pause), "Joy invite sent", or a reason to check the number (convex/joyAutoInvite.ts).
 */
export function JoyInviteChip({ patientId, className }: { patientId: string; className?: string }) {
  const status = useQuery(statusRef, { patientId: patientId as Id<'users'> })
  const cancel = useMutation(cancelRef)
  const [busy, setBusy] = useState(false)
  if (!status) return null
  const shown = label(status)
  if (!shown) return null

  const stop = async () => {
    setBusy(true)
    try {
      await cancel({ patientId: patientId as Id<'users'> })
      toast.success('Joy won’t message them', { description: 'You can still send a Connect to Joy link yourself.' })
    } catch {
      toast.error('Couldn’t stop it. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold leading-5',
        TONES[shown.tone],
        className
      )}
      title={shown.title}
    >
      <WhatsApp className="h-3 w-3" aria-hidden />
      {shown.text}
      {status.state === 'scheduled' && (
        <button
          type="button"
          onClick={() => void stop()}
          disabled={busy}
          className="ml-1 rounded-full underline underline-offset-2 hover:opacity-80 disabled:opacity-50"
        >
          Don’t send
        </button>
      )}
    </span>
  )
}
