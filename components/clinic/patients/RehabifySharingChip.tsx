'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Loader2, Lock, Share2 } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { errorText } from '@/components/clinic/hmo/hmoApi'
import { stopShareRef, type SharingLevel } from '@/components/clinic/settings/PatientPrivacyPanel'
import type { Id } from '@/convex/_generated/dataModel'
import { cn } from '@/lib/utils'

type Status = {
  clinicLevel: SharingLevel
  rehabifyOwn: boolean
  share: { id: Id<'clinicPatientShares'>; until: number | null; reason: string | null; sharedAt: number } | null
  canEdit: boolean
}

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const statusRef = makeFunctionReference<'query', { patientId: Id<'users'> }, Status | null>('clinicPatientSharing:patientSharing')
const shareRef = makeFunctionReference<
  'mutation',
  { patientId: Id<'users'>; days?: number; reason?: string },
  { shareId: Id<'clinicPatientShares'>; until: number | null }
>('clinicPatientSharing:sharePatient')

const LEVEL_TEXT: Record<SharingLevel, string> = {
  ids: 'Rehabify sees their ID only',
  names: 'Rehabify sees their name only',
  full: 'Rehabify sees their details',
}

const DURATIONS = [
  { days: 1, label: '1 day' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: undefined, label: 'Until I stop it' },
] as const

/**
 * On a clinic patient's record: what Rehabify's team can see of this patient, and sharing them
 * for a support case (convex/clinicPatientSharing.ts). Clinic settings › Privacy sets the default.
 */
export function RehabifySharingChip({ patientId, className }: { patientId: string; className?: string }) {
  const status = useQuery(statusRef, { patientId: patientId as Id<'users'> })
  const share = useMutation(shareRef)
  const stop = useMutation(stopShareRef)
  const [open, setOpen] = useState(false)
  const [days, setDays] = useState<number | undefined>(7)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  if (!status) return null

  const shared = status.rehabifyOwn || status.share !== null || status.clinicLevel === 'full'
  const text = status.rehabifyOwn
    ? 'Also a Rehabify patient'
    : status.share
      ? status.share.until
        ? `Shared with Rehabify until ${format(status.share.until, 'd MMM')}`
        : 'Shared with Rehabify'
      : LEVEL_TEXT[status.clinicLevel]

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try {
      await work()
      toast.success(done)
      setOpen(false)
      setReason('')
    } catch (error) {
      toast.error(errorText(error, 'Couldn’t save. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold leading-5 transition-colors',
            shared ? 'bg-pt-blue-bg text-pt-blue-fg' : 'bg-pt-sunken text-pt-muted hover:text-pt-ink',
            className
          )}
          title="What Rehabify’s team can see about this patient"
        >
          {shared ? <Share2 className="h-3 w-3" aria-hidden /> : <Lock className="h-3 w-3" aria-hidden />}
          {text}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 space-y-3 p-4">
        {status.rehabifyOwn ? (
          <p className="text-sm text-pt-muted">
            This patient came to you through Rehabify (Find a Physio, Joy or a Rehabify referral), so Rehabify’s team already knows
            them and sees their details.
          </p>
        ) : status.share ? (
          <>
            <p className="text-sm text-pt-ink">
              Rehabify’s team can see this patient’s name and contact details
              {status.share.until ? ` until ${format(status.share.until, 'd MMM, HH:mm')}` : ' until you stop it'}.
            </p>
            {status.share.reason ? <p className="text-xs text-pt-muted">Reason: {status.share.reason}</p> : null}
            {status.canEdit ? (
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                disabled={busy}
                onClick={() => void run(() => stop({ shareId: status.share!.id }), 'Stopped sharing')}
              >
                {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                Stop sharing
              </Button>
            ) : null}
          </>
        ) : (
          <>
            <p className="text-sm text-pt-ink">
              {status.clinicLevel === 'full'
                ? 'Your clinic shares patients’ details with Rehabify (Clinic settings › Privacy).'
                : `${LEVEL_TEXT[status.clinicLevel]} (Clinic settings › Privacy). Share this patient’s details when you need Rehabify’s help with them.`}
            </p>
            {status.clinicLevel !== 'full' && status.canEdit ? (
              <>
                <div className="grid grid-cols-2 gap-1.5">
                  {DURATIONS.map((option) => (
                    <button
                      key={option.label}
                      type="button"
                      onClick={() => setDays(option.days)}
                      className={cn(
                        'rounded-lg border px-2 py-1.5 text-xs font-medium',
                        days === option.days ? 'border-pt-ink bg-pt-sunken text-pt-ink' : 'border-pt-line text-pt-muted hover:bg-pt-hover'
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={200}
                  placeholder="Why (optional), e.g. a payment problem"
                  className="h-9 text-sm"
                />
                <Button
                  size="sm"
                  className="w-full bg-pt-primary text-pt-on-primary hover:opacity-90"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => share({ patientId: patientId as Id<'users'>, days, reason: reason.trim() || undefined }),
                      'Shared with Rehabify'
                    )
                  }
                >
                  {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                  Share with Rehabify
                </Button>
              </>
            ) : status.clinicLevel !== 'full' ? (
              <p className="text-xs text-pt-muted">Only the clinic owner or a full-access admin can share a patient.</p>
            ) : null}
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
