'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { BadgeCheck, ExternalLink, Mail } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { AdminPage, EmptyState, PageHeader, Panel, StatusBadge } from '@/components/admin/ui'
import type { Id } from '@/convex/_generated/dataModel'
import { NewTag } from '@/components/common/NewTag'
import { LAST_WEEK_TAGGED_AT } from '@/lib/newFeature'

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
    board: string | null
    country: string | null
  }[]
  recent: {
    _id: Id<'licenceRenewals'>
    name: string
    licenseNumber: string
    expiryDate: string
    status: 'approved' | 'rejected'
    submittedAt: number
    decidedAt: number | null
    decidedBy: string | null
    note: string | null
    registerChecked: boolean
    fileUrl: string | null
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
    hasEmail: boolean
    emailedAt: number | null
  }[]
}

// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
const listRef = makeFunctionReference<'query', Record<string, never>, Data>('licences:listLicences')
// MRTB's public "Verify Practitioner" lookup is on its site (physios abroad: their own board's register)
const MRTB_URL = 'https://www.mrtb.gov.ng/'
const decideRef = makeFunctionReference<'mutation', { renewalId: Id<'licenceRenewals'>; approve: boolean; note?: string; registerChecked?: boolean }, { success: boolean }>(
  'licences:decideRenewal'
)
const pauseRef = makeFunctionReference<'mutation', { userId: Id<'users'>; paused: boolean }, { success: boolean }>('licences:setListingPausedForLicence')
const autoRef = makeFunctionReference<'mutation', { on: boolean }, { success: boolean }>('licences:setLicenceAutoPause')
// Owner 8 Dec: email physios about their expired (or expiring) licence
const emailRef = makeFunctionReference<'mutation', { userIds: Id<'users'>[] }, { sent: number; skipped: number }>('licences:emailLicenceReminder')
const RECENT_MS = 3 * 24 * 60 * 60 * 1000

const pretty = (date: string) => format(new Date(`${date}T12:00:00Z`), 'd MMM yyyy')

/**
 * Licences: renewed licences physios sent to check, and licences running out or expired, with
 * the switch that pauses a lapsed physio's listing by itself (convex/licences.ts).
 */
export default function AdminLicencesPage() {
  const data = useQuery(listRef, {})
  const decide = useMutation(decideRef)
  const pause = useMutation(pauseRef)
  const sendEmails = useMutation(emailRef)
  const setAuto = useMutation(autoRef)
  const [notes, setNotes] = useState<Record<string, string>>({})
  // Renewals whose number the admin found on the board's register (required to approve)
  const [checked, setChecked] = useState<Record<string, boolean>>({})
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
                    <div className="flex flex-wrap items-center gap-3 rounded-xl bg-neutral-50 px-3 py-2 text-sm dark:bg-white/[0.04]">
                      {!r.country || /nigeria/i.test(r.country) ? (
                        <a href={MRTB_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline underline-offset-2">
                          Check No. {r.licenseNumber} on the MRTB register (Verify Practitioner) <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      ) : (
                        <span className="text-neutral-600 dark:text-neutral-300">
                          Check No. {r.licenseNumber} on the register of {r.board ?? 'their licensing board'} ({r.country})
                        </span>
                      )}
                      <label className="flex items-center gap-2">
                        <input type="checkbox" className="h-4 w-4" checked={Boolean(checked[r._id])} onChange={(e) => setChecked({ ...checked, [r._id]: e.target.checked })} />
                        I found this number on the register, current to the new date
                        <NewTag since={LAST_WEEK_TAGGED_AT} />
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        disabled={busy === r._id || !checked[r._id]}
                        onClick={() => void run(r._id, () => decide({ renewalId: r._id, approve: true, registerChecked: true }), 'Approved')}
                      >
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
              <h2 className="text-base font-semibold">Recent renewals</h2>
              <p className="mt-0.5 text-xs text-neutral-500">
                Licences physios re-uploaded in the last 90 days (Settings › Documents › Licence), and who checked them.
              </p>
            </div>
            {data.recent.length === 0 ? (
              <p className="px-5 py-4 text-sm text-neutral-500 sm:px-6">None yet.</p>
            ) : (
              <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                {data.recent.map((r) => (
                  <li key={r._id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm sm:px-6">
                    <div className="min-w-0">
                      <span className="font-semibold">{r.name}</span>{' '}
                      <StatusBadge tone={r.status === 'approved' ? 'green' : 'red'}>{r.status === 'approved' ? 'Approved' : 'Declined'}</StatusBadge>
                      <p className="text-xs text-neutral-500">
                        Uploaded {format(r.submittedAt, 'd MMM yyyy, HH:mm')} · No. {r.licenseNumber} · valid to {pretty(r.expiryDate)}
                        {r.decidedAt ? ` · ${r.status === 'approved' ? 'approved' : 'declined'} ${format(r.decidedAt, 'd MMM, HH:mm')}${r.decidedBy ? ` by ${r.decidedBy}` : ''}` : ''}
                        {r.note ? ` · "${r.note}"` : ''}
                        {r.status === 'approved' ? (r.registerChecked ? ' · checked on the register' : ' · approved before register checks') : ''}
                      </p>
                    </div>
                    {r.fileUrl && (
                      <a href={r.fileUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold underline underline-offset-4">
                        <ExternalLink className="h-3.5 w-3.5" /> Licence file
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel>
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-5 sm:px-6">
              <h2 className="text-base font-semibold">Expired or expiring in 60 days</h2>
              {(() => {
                const toEmail = data.expiring.filter((e) => e.daysLeft < 0 && e.hasEmail && !e.renewalWaiting && !(e.emailedAt && Date.now() - e.emailedAt < RECENT_MS))
                return toEmail.length > 0 ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy === 'email-all'}
                    onClick={() => {
                      if (!window.confirm(`Email all ${toEmail.length} physios whose licence has expired, asking them to upload the renewed one?`)) return
                      void run('email-all', () => sendEmails({ userIds: toEmail.map((e) => e.userId) }), `Emails on their way to ${toEmail.length} physios`)
                    }}
                  >
                    <Mail className="mr-1.5 h-3.5 w-3.5" /> Email all expired ({toEmail.length})
                  </Button>
                ) : null
              })()}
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
                        {e.emailedAt && <StatusBadge tone="teal">Emailed {format(e.emailedAt, 'd MMM')}</StatusBadge>}
                      </span>
                    </div>
                    {e.hasEmail && !e.renewalWaiting && !(e.emailedAt && Date.now() - e.emailedAt < RECENT_MS) && (
                      <Button size="sm" variant="ghost" disabled={busy === `mail-${e.userId}`} onClick={() => void run(`mail-${e.userId}`, () => sendEmails({ userIds: [e.userId] }), `Email sent to ${e.name}`)}>
                        <Mail className="mr-1.5 h-3.5 w-3.5" /> Email
                      </Button>
                    )}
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
