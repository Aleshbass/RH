'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { BadgeCheck, ExternalLink } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { AdminPage, EmptyState, PageHeader, Panel, StatusBadge } from '@/components/admin/ui'
import type { Id } from '@/convex/_generated/dataModel'

type Data = {
  autoPause: boolean
  wouldPause: number
  pending: {
    _id: Id<'licenceRenewals'>
    userId: Id<'users'>
    name: string
    licenseNumber: string
    expiryDate: string
    previousExpiry: string | null
    previousNumber: string | null
    fileUrl: string | null
    submittedAt: number
  }[]
  expiring: {
    userId: Id<'users'>
    name: string
    licenseNumber: string | null
    expiryDate: string
    daysLeft: number
    listed: boolean
    pausedForLicence: boolean
    renewalWaiting: boolean
  }[]
}

// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
const listRef = makeFunctionReference<'query', Record<string, never>, Data>('licences:listLicences')
const decideRef = makeFunctionReference<'mutation', { renewalId: Id<'licenceRenewals'>; approve: boolean; note?: string }, { success: boolean }>(
  'licences:decideRenewal'
)
const pauseRef = makeFunctionReference<'mutation', { userId: Id<'users'>; paused: boolean }, { success: boolean }>('licences:setListingPausedForLicence')
const autoRef = makeFunctionReference<'mutation', { on: boolean }, { success: boolean }>('licences:setLicenceAutoPause')

const pretty = (date: string) => format(new Date(`${date}T12:00:00Z`), 'd MMM yyyy')

/**
 * Licences: renewed licences physios sent to check, and licences running out or expired, with
 * the switch that pauses a lapsed physio's listing by itself (convex/licences.ts).
 */
export default function AdminLicencesPage() {
  const data = useQuery(listRef, {})
  const decide = useMutation(decideRef)
  const pause = useMutation(pauseRef)
  const setAuto = useMutation(autoRef)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)

  const run = async (key: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(key)
    try {
      await fn()
      toast.success(done)
    } catch (err) {
      toast.error((err as { data?: string })?.data ?? 'Couldn’t do that.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Rehabify Physios"
        title="Licences"
        description="Renewals to check, and licences running out. Patients can only book physios with a valid licence."
      />
      {data === undefined ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : (
        <>
          <Panel>
            <label className="flex items-start justify-between gap-4 px-5 py-4 sm:px-6">
              <span>
                <span className="block text-sm font-semibold">Pause listings when a licence expires</span>
                <span className="block text-sm text-neutral-500">
                  Each morning, physios whose licence has expired (and who haven’t sent a renewal) come off the marketplace and Joy until a renewal is approved.
                  {!data.autoPause && data.wouldPause > 0 && ` Turning it on now would pause ${data.wouldPause}: check the list below first.`}
                </span>
              </span>
              <Switch checked={data.autoPause} disabled={busy === 'auto'} onCheckedChange={(on) => void run('auto', () => setAuto({ on }), on ? 'Automatic pausing on' : 'Automatic pausing off')} />
            </label>
          </Panel>

          <Panel>
            <div className="px-5 pt-5 sm:px-6">
              <h2 className="text-base font-semibold">Renewals to check</h2>
            </div>
            {data.pending.length === 0 ? (
              <EmptyState icon={<BadgeCheck />} title="Nothing to check" description="When a physio sends a renewed licence it appears here." />
            ) : (
              <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                {data.pending.map((r) => (
                  <li key={r._id} className="space-y-2 px-5 py-4 sm:px-6">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold">{r.name}</span>
                      <span className="text-neutral-500">
                        No. {r.licenseNumber}
                        {r.previousNumber && r.previousNumber !== r.licenseNumber ? ` (was ${r.previousNumber})` : ''} · valid to {pretty(r.expiryDate)}
                        {r.previousExpiry ? ` (was ${pretty(r.previousExpiry)})` : ''} · sent {format(r.submittedAt, 'd MMM')}
                      </span>
                      {r.fileUrl && (
                        <a href={r.fileUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline underline-offset-2">
                          Open the licence <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" disabled={busy === r._id} onClick={() => void run(r._id, () => decide({ renewalId: r._id, approve: true }), 'Approved')}>
                        Approve
                      </Button>
                      <Input
                        className="h-9 max-w-xs"
                        placeholder="Why not (for the physio)"
                        value={notes[r._id] ?? ''}
                        onChange={(e) => setNotes({ ...notes, [r._id]: e.target.value })}
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy === r._id || !(notes[r._id] ?? '').trim()}
                        onClick={() => void run(r._id, () => decide({ renewalId: r._id, approve: false, note: notes[r._id] }), 'Sent back to the physio')}
                      >
                        Send back
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel>
            <div className="px-5 pt-5 sm:px-6">
              <h2 className="text-base font-semibold">Expired or expiring in 60 days</h2>
            </div>
            {data.expiring.length === 0 ? (
              <EmptyState icon={<BadgeCheck />} title="All licences are current" description="Nobody’s licence runs out in the next 60 days." />
            ) : (
              <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                {data.expiring.map((e) => (
                  <li key={e.userId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-6">
                    <div className="min-w-0 text-sm">
                      <span className="font-semibold">{e.name}</span>{' '}
                      <span className="text-neutral-500">
                        {e.licenseNumber ? `No. ${e.licenseNumber} · ` : ''}
                        {e.daysLeft < 0 ? `expired ${pretty(e.expiryDate)}` : `expires ${pretty(e.expiryDate)} (${e.daysLeft} days)`}
                      </span>
                      <span className="ml-2 inline-flex gap-1">
                        {e.renewalWaiting && <StatusBadge tone="amber">Renewal sent</StatusBadge>}
                        {e.pausedForLicence && <StatusBadge tone="red">Paused</StatusBadge>}
                        {!e.listed && !e.pausedForLicence && <StatusBadge>Not listed</StatusBadge>}
                      </span>
                    </div>
                    {e.daysLeft < 0 &&
                      (e.pausedForLicence ? (
                        <Button size="sm" variant="outline" disabled={busy === e.userId} onClick={() => void run(e.userId, () => pause({ userId: e.userId, paused: false }), 'Listing restored')}>
                          Restore listing
                        </Button>
                      ) : (
                        e.listed && (
                          <Button size="sm" variant="outline" disabled={busy === e.userId} onClick={() => void run(e.userId, () => pause({ userId: e.userId, paused: true }), 'Listing paused')}>
                            Pause listing
                          </Button>
                        )
                      ))}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
    </AdminPage>
  )
}
