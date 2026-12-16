'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import {
  BellRing,
  CheckCircle,
  Dumbbell,
  HeartHandshake,
  Loader2,
  Megaphone,
  MessageCircle,
  Pause,
  Send,
  Smile,
  UserX,
  Users,
  WalletCards,
  WhatsApp,
} from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ConfirmDialog, Panel, StatTile, StatusBadge, primaryButtonClass, softButtonClass } from '@/components/admin/ui'
import { wellbeingRefs } from './refs'
import { MODE_INFO, day, errorText, usd } from './shared'

const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '—')

/** Overview: the switch's state, who is in, and the last 30 days of messages, cost and bookings. */
export function OverviewTab({ onOpenSettings }: { onOpenSettings: () => void }) {
  const data = useQuery(wellbeingRefs.adminOverview, {})

  if (data === undefined) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-40 w-full rounded-2xl" />
        <Skeleton className="h-40 w-full rounded-2xl" />
      </div>
    )
  }

  const mode = MODE_INFO[data.mode]
  const count = (status: string) => data.profiles[status] ?? 0
  const l = data.last30
  const overBudget = data.budgetUsd > 0 && l.costUsd >= data.budgetUsd

  return (
    <div className="space-y-6">
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-rh-ink dark:text-white">
              Mode <StatusBadge tone={mode.tone}>{mode.label}</StatusBadge>
            </p>
            <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
              {mode.line}
              {data.mode === 'test' &&
                ` ${data.testPhones === 0 ? 'No test numbers yet.' : `${data.testPhones} test ${data.testPhones === 1 ? 'number' : 'numbers'}.`}`}
            </p>
          </div>
          <Button variant="outline" className={softButtonClass} onClick={onOpenSettings}>
            Change in Settings
          </Button>
        </div>
      </Panel>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-rh-ink dark:text-white">People</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <StatTile label="Opted in" value={count('active')} icon={Users} hint="Getting messages" />
          <StatTile label="Answering questions" value={count('onboarding')} icon={MessageCircle} tone="neutral" hint="Said yes, setting up" />
          <StatTile
            label="Paused"
            value={count('paused')}
            icon={Pause}
            tone="neutral"
            info="Paused by the person, by an admin, or by Joy after several messages went unanswered."
          />
          <StatTile
            label="Paused by care"
            value={count('paused_care')}
            icon={HeartHandshake}
            tone="neutral"
            info="A clinic or independent physio took them on, so wellbeing stopped by itself. Admins see these people by Rehabify ID only."
          />
          <StatTile label="Opted out" value={count('opted_out')} icon={UserX} tone="neutral" />
        </div>
        {count('invited') > 0 && (
          <p className="text-xs text-neutral-500">
            {count('invited')} invited and not answered yet.
          </p>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-rh-ink dark:text-white">Last 30 days</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile label="Sent" value={l.sent} icon={Send} hint={`${l.queued} planned in all`} />
          <StatTile label="Delivered" value={l.delivered} icon={CheckCircle} tone="mint" hint={`${pct(l.delivered, l.sent)} of sent`} />
          <StatTile label="Read" value={l.read} icon={Smile} tone="mint" hint={`${pct(l.read, l.sent)} of sent`} />
          <StatTile
            label="Replies and taps"
            value={l.replied}
            icon={MessageCircle}
            hint={`${pct(l.replied, l.sent)} of sent`}
            info="They wrote back or tapped a button under the message."
          />
          <StatTile
            label="Free and paid"
            value={`${l.free} · ${l.paid}`}
            icon={WhatsApp}
            tone="neutral"
            hint="Free first, paid only when needed"
            info="Free: sent inside WhatsApp's 24-hour window after the person last wrote to Joy. Paid: a Meta marketing template, at most the weekly paid limit in Settings."
          />
          <StatTile
            label="Failed or skipped"
            value={`${l.failed} · ${l.skipped}`}
            icon={BellRing}
            tone={l.failed > 0 ? 'attention' : 'neutral'}
            info="Failed: WhatsApp didn't deliver it. Skipped: the limits, quiet hours, budget or a newer message stopped it, or it was cancelled."
          />
          <StatTile
            label="Consultations booked"
            value={l.conversions}
            icon={Megaphone}
            tone="mint"
            info="Bookings made within 14 days of a wellbeing message."
          />
          <StatTile
            label="Cost"
            value={usd(l.costUsd)}
            icon={WalletCards}
            tone={overBudget ? 'attention' : 'neutral'}
            hint={`Monthly budget ${usd(data.budgetUsd)}${overBudget ? ': paid sends stop for the month' : ''}`}
            info="Estimated from the rate card in Settings. Once a calendar month's spend reaches the budget, only free messages go out until the next month."
          />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-rh-ink dark:text-white">Programmes and challenges</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <StatTile label="On a programme now" value={data.programmes.active} icon={Dumbbell} />
          <StatTile label="Finished" value={data.programmes.completed} icon={CheckCircle} tone="mint" />
        </div>
      </section>

      <InvitePanel onOpenSettings={onOpenSettings} />
    </div>
  )
}

/** The one-time invite to direct Rehabify users already chatting with Joy. */
function InvitePanel({ onOpenSettings }: { onOpenSettings: () => void }) {
  const preview = useQuery(wellbeingRefs.adminInvitePreview, {})
  const sendInvites = useMutation(wellbeingRefs.adminSendInvites)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)

  const send = async () => {
    setBusy(true)
    try {
      const result = await sendInvites({})
      toast.success(result.mode === 'live' ? 'Invites are on their way' : 'Invites are on their way to the test numbers')
    } catch (e) {
      toast.error(errorText(e))
      throw e
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel
      title="Invite people already on Joy"
      description="A one-time WhatsApp message from Joy asking direct Rehabify users who already chat with Joy whether they’d like everyday tips. Clinic and independent physio patients are never invited, and nor is anyone who already has Joy Wellbeing."
    >
      {preview === undefined ? (
        <div className="p-5">
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
      ) : (
        <div className="space-y-4 p-5 pt-3">
          <div className="flex flex-wrap gap-6">
            <div>
              <p className="text-xs text-neutral-500">Could be invited</p>
              <p className="text-2xl font-semibold tabular-nums text-rh-ink dark:text-white">{preview.eligible}</p>
            </div>
            <div>
              <p className="text-xs text-neutral-500">Would get it now</p>
              <p className="text-2xl font-semibold tabular-nums text-rh-ink dark:text-white">{preview.allowedNow}</p>
            </div>
            <div>
              <p className="text-xs text-neutral-500">Mode</p>
              <p className="mt-1.5">
                <StatusBadge tone={MODE_INFO[preview.mode].tone}>{MODE_INFO[preview.mode].label}</StatusBadge>
              </p>
            </div>
          </div>
          {preview.looked >= 2000 && <p className="text-xs text-neutral-500">Counted from the first 2,000 people on Joy.</p>}

          {preview.mode === 'off' ? (
            <p className="text-sm text-neutral-600 dark:text-neutral-300">
              Switch to Test or Live first.{' '}
              <button type="button" className="font-medium underline underline-offset-2" onClick={onOpenSettings}>
                Open Settings
              </button>
            </p>
          ) : preview.mode === 'test' ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button className={primaryButtonClass} disabled={busy || preview.allowedNow === 0} onClick={() => void send().catch(() => undefined)}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Send to test numbers
              </Button>
              <p className="text-xs text-neutral-500">
                Test mode: only test numbers get it, and you can send it again. A test number that already has Joy Wellbeing isn’t invited again.
              </p>
            </div>
          ) : preview.sentAt ? (
            <p className="flex items-center gap-2 text-sm text-rh-ink dark:text-white">
              <CheckCircle className="h-4 w-4 text-[#047857] dark:text-rh-lime" />
              Sent on {day(preview.sentAt)}. It can only go out once.
            </p>
          ) : !preview.template ? (
            <p className="text-sm text-neutral-600 dark:text-neutral-300">
              Add the approved invite template name first, so people outside WhatsApp’s 24-hour window can get it.{' '}
              <button type="button" className="font-medium underline underline-offset-2" onClick={onOpenSettings}>
                Open Settings
              </button>
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Button className={primaryButtonClass} disabled={busy || preview.allowedNow === 0} onClick={() => setConfirm(true)}>
                <Send className="mr-1.5 h-4 w-4" />
                Send the invite
              </Button>
              <p className="text-xs text-neutral-500">Live: this goes out once only, using the “{preview.template}” template where needed.</p>
            </div>
          )}
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Send the one-time invite?"
        description={`About ${preview?.allowedNow ?? 0} people get a WhatsApp invite from Joy over the next few minutes. Anyone outside WhatsApp’s 24-hour window gets the paid “${preview?.template ?? ''}” template. This can only be done once.`}
        confirmLabel="Send the invite"
        onConfirm={send}
      />
    </Panel>
  )
}
