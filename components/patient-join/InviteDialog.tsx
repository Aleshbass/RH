'use client'

import { useState } from 'react'
import { useMutation } from 'convex/react'
import { ConvexError } from 'convex/values'
import { toast } from 'sonner'
import { PatientDrawer } from '@/components/patient/ui'
import { JoyInviteNote } from '@/components/joy/JoyInviteChip'
import { Loader2, Send } from '@/components/icons'
import { playSound } from '@/lib/sounds'
import { InviteStep } from './InviteStep'
import { joinRefs, type PatientJoinState } from './refs'

/**
 * "Send link" from a patient's record (also opened by ?invite=1 from a notification), in the
 * portal's drawer: WhatsApp, or a QR code when they're in the room, with live progress.
 * For a patient added with "Add record only" it starts with "Send invite": that sends their
 * email invite and Joy's WhatsApp hello, as if they'd been invited when added.
 */
export function InviteDialog({
  open,
  onOpenChange,
  patientId,
  firstName,
  join,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  patientId: string
  firstName: string
  join?: PatientJoinState | null
}) {
  const sendInvite = useMutation(joinRefs.sendInvite)
  const [busy, setBusy] = useState(false)
  const [started, setStarted] = useState(false)
  const joined = join?.status === 'joined' || join?.status === 'programme_started'
  // Joined on WhatsApp (said YES to Joy) but no app login yet: this link sets one up
  const newPin = joined && join?.appLogin !== false
  const confirm = Boolean(join?.recordOnly) && !started

  const change = (next: boolean) => {
    onOpenChange(next)
    if (!next) window.setTimeout(() => setStarted(false), 250)
  }

  const start = async () => {
    setBusy(true)
    try {
      await sendInvite({ patientId })
      playSound('success')
      setStarted(true)
    } catch (error) {
      toast.error(error instanceof ConvexError && typeof error.data === 'string' ? error.data : 'Couldn’t send the invite. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <PatientDrawer
      open={open}
      onOpenChange={change}
      title={confirm ? `Send ${firstName} their invite` : newPin ? `New sign-in link for ${firstName}` : `Send ${firstName} their link`}
      description={
        confirm
          ? 'They’re on your list as Record only. Nothing has been sent to them yet.'
          : newPin
            ? 'For a forgotten PIN or a locked account. They choose a new PIN; the old one stops working.'
            : 'They join with their phone number and a PIN. No email or password.'
      }
    >
      {open && confirm && (
        <div className="space-y-4">
          <ul className="space-y-2 rounded-2xl bg-pt-sunken p-4 text-sm leading-relaxed text-pt-ink">
            <li>Joy says hello on WhatsApp, and they get an email invite if they have an email.</li>
            <li>Then send their link from your own WhatsApp, or show a QR code if they’re with you.</li>
            <li className="text-pt-muted">Joy, their home programme and messages switch on once they accept.</li>
          </ul>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => change(false)}
              disabled={busy}
              className="inline-flex h-11 items-center justify-center rounded-xl bg-pt-sunken px-4 text-sm font-semibold text-pt-ink transition hover:bg-pt-hover disabled:opacity-50"
            >
              Not yet
            </button>
            <button
              type="button"
              onClick={() => void start()}
              disabled={busy}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-rh-lime px-4 text-sm font-semibold text-rh-ink transition hover:bg-rh-lime-deep active:scale-[0.98] disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Send invite
            </button>
          </div>
        </div>
      )}
      {open && !confirm && (
        <div className="space-y-3">
          {started && <JoyInviteNote patientId={patientId} firstName={firstName} />}
          <InviteStep patientId={patientId} firstName={firstName} onDone={() => change(false)} />
        </div>
      )}
    </PatientDrawer>
  )
}
