'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Loader2, Lock } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Panel } from '@/components/clinic/ui'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { errorText } from '@/components/clinic/hmo/hmoApi'
import type { Id } from '@/convex/_generated/dataModel'
import { cn } from '@/lib/utils'

export type SharingLevel = 'ids' | 'names' | 'full'

type Share = {
  id: Id<'clinicPatientShares'>
  patientId: Id<'users'>
  patientName: string
  rehabifyId: string | null
  sharedAt: number
  until: number | null
  reason: string | null
  sharedBy: string | null
}

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const getRef = makeFunctionReference<
  'query',
  Record<string, never>,
  { level: SharingLevel; canEdit: boolean; updatedAt: number | null; updatedBy: string | null; shares: Share[] } | null
>('clinicPatientSharing:clinicSharing')
const setRef = makeFunctionReference<'mutation', { level: SharingLevel }, { level: SharingLevel }>('clinicPatientSharing:setClinicSharing')
export const stopShareRef = makeFunctionReference<'mutation', { shareId: Id<'clinicPatientShares'> }, { stopped: boolean }>(
  'clinicPatientSharing:stopSharingPatient'
)

export const LEVELS: { value: SharingLevel; title: string; body: string }[] = [
  {
    value: 'ids',
    title: 'Patient IDs only (recommended)',
    body: 'Rehabify’s team sees each patient as their Rehabify ID, e.g. RH-P-100234. No names, emails, phone numbers, photos or addresses.',
  },
  {
    value: 'names',
    title: 'Names',
    body: 'The team sees names, so support is quicker. Emails, phone numbers, photos and addresses stay hidden.',
  },
  {
    value: 'full',
    title: 'Names and contact details',
    body: 'The team sees what you see on a patient’s details, and can view your dashboard as you when you ask for help.',
  },
]

/**
 * Clinic settings › Privacy: what Rehabify's admin team sees about the clinic's own patients
 * (convex/clinicPatientSharing.ts). Patients who came through Rehabify are Rehabify's too and
 * aren't affected.
 */
export function PatientPrivacyPanel() {
  const { requireFullAccess } = useClinicAccess()
  const data = useQuery(getRef, {})
  const setLevel = useMutation(setRef)
  const stop = useMutation(stopShareRef)
  const [saving, setSaving] = useState<SharingLevel | null>(null)
  const [stopping, setStopping] = useState<string | null>(null)
  if (!data) return null

  const choose = async (level: SharingLevel) => {
    if (level === data.level || !requireFullAccess('Privacy')) return
    setSaving(level)
    try {
      await setLevel({ level })
      toast.success(level === 'ids' ? 'Rehabify now sees patient IDs only' : 'Saved', {
        description: level === 'full' ? 'You can change this back at any time.' : undefined,
      })
    } catch (error) {
      toast.error(errorText(error, 'Couldn’t save. Try again.'))
    } finally {
      setSaving(null)
    }
  }

  const stopShare = async (share: Share) => {
    setStopping(share.id)
    try {
      await stop({ shareId: share.id })
      toast.success(`Stopped sharing ${share.patientName}`)
    } catch (error) {
      toast.error(errorText(error, 'Couldn’t stop it. Try again.'))
    } finally {
      setStopping(null)
    }
  }

  return (
    <Panel
      title="Privacy"
      description="Your patients are yours. Choose what Rehabify’s support team can see about them."
    >
      <div className="space-y-4 p-4 sm:p-5">
        <div role="radiogroup" aria-label="What Rehabify can see" className="grid gap-2">
          {LEVELS.map((option) => {
            const selected = data.level === option.value
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={!data.canEdit || saving !== null}
                onClick={() => void choose(option.value)}
                className={cn(
                  'flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left transition-colors',
                  selected ? 'border-pt-ink bg-pt-sunken' : 'border-pt-line hover:bg-pt-hover',
                  !data.canEdit && 'cursor-default'
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                    selected ? 'border-pt-ink' : 'border-pt-line-strong'
                  )}
                >
                  {selected ? <span className="h-2 w-2 rounded-full bg-pt-ink" /> : null}
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-sm font-semibold text-pt-ink">
                    {option.title}
                    {saving === option.value ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  </span>
                  <span className="mt-0.5 block text-sm text-pt-muted">{option.body}</span>
                </span>
              </button>
            )
          })}
        </div>

        <p className="flex items-start gap-2 text-xs text-pt-muted">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Patients who came to you through Rehabify (Find a Physio, Joy or a Rehabify referral) are Rehabify’s patients too, so
            the team sees them either way. Rehabify never emails your patients its own marketing. To share one patient for a support
            case, open their record and choose <span className="font-medium text-pt-ink">Share with Rehabify</span>.
            {!data.canEdit ? ' Only the clinic owner or a full-access admin can change this.' : ''}
          </span>
        </p>
        {data.updatedAt ? (
          <p className="text-xs text-pt-faint">
            Last changed {format(data.updatedAt, 'd MMM yyyy')}
            {data.updatedBy ? ` by ${data.updatedBy}` : ''}
          </p>
        ) : null}

        {data.shares.length > 0 ? (
          <div className="space-y-2">
            <p className="text-sm font-semibold text-pt-ink">Patients shared with Rehabify</p>
            <ul className="divide-y divide-pt-line rounded-xl border border-pt-line">
              {data.shares.map((share) => (
                <li key={share.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-pt-ink">
                      {share.patientName}
                      {share.rehabifyId ? <span className="ml-2 text-xs font-normal text-pt-muted">{share.rehabifyId}</span> : null}
                    </p>
                    <p className="truncate text-xs text-pt-muted">
                      {share.until ? `Until ${format(share.until, 'd MMM, HH:mm')}` : 'Until you stop it'}
                      {share.reason ? ` · ${share.reason}` : ''}
                      {share.sharedBy ? ` · by ${share.sharedBy}` : ''}
                    </p>
                  </div>
                  {data.canEdit ? (
                    <Button variant="outline" size="sm" disabled={stopping === share.id} onClick={() => void stopShare(share)}>
                      {stopping === share.id ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                      Stop sharing
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Panel>
  )
}
