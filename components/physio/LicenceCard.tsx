'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Loader2 } from '@/components/icons'
import { StatusBadge } from '@/components/physio/ui'
import { SettingsSection } from '@/components/physio/SettingsUI'

type MyLicence = {
  licenseNumber: string | null
  expiryDate: string | null
  daysLeft: number | null
  lapsed: boolean
  listingPaused: boolean
  pending: { expiryDate: string; licenseNumber: string; submittedAt: number } | null
  lastRejected: { note: string | null; at: number | null } | null
}

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const licenceRef = makeFunctionReference<'query', Record<string, never>, MyLicence | null>('licences:getMyLicence')
const submitRef = makeFunctionReference<'mutation', { licenseNumber: string; expiryDate: string }, { success: boolean }>('licences:submitLicenceRenewal')

const pretty = (date: string) => format(new Date(`${date}T12:00:00Z`), 'd MMMM yyyy')

/**
 * Settings › Documents: your licence and when it runs out. Upload the renewed licence below, then
 * send its new expiry here for Rehabify to check (convex/licences.ts).
 */
export function LicenceCard() {
  const licence = useQuery(licenceRef, {})
  const submit = useMutation(submitRef)
  const [open, setOpen] = useState(false)
  const [number, setNumber] = useState('')
  const [expiry, setExpiry] = useState('')
  const [busy, setBusy] = useState(false)
  if (!licence) return null

  const send = async () => {
    setBusy(true)
    try {
      await submit({ licenseNumber: number, expiryDate: expiry })
      toast.success('Sent for checking', { description: 'We’ll let you know when it’s approved, usually within a working day.' })
      setOpen(false)
    } catch (err) {
      toast.error((err as { data?: string })?.data ?? 'Could not send it.')
    } finally {
      setBusy(false)
    }
  }

  const tone = licence.lapsed || (licence.daysLeft !== null && licence.daysLeft < 0) ? 'rose' : licence.daysLeft !== null && licence.daysLeft <= 30 ? 'amber' : 'green'
  return (
    <SettingsSection title="Your licence" description="Patients can only book physiotherapists with a valid licence.">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-neutral-700 dark:text-neutral-300">{licence.licenseNumber ? `No. ${licence.licenseNumber}` : 'No licence number saved'}</span>
          {licence.expiryDate && (
            <StatusBadge tone={tone}>
              {licence.daysLeft !== null && licence.daysLeft < 0 ? `Expired ${pretty(licence.expiryDate)}` : `Valid to ${pretty(licence.expiryDate)}`}
            </StatusBadge>
          )}
          {licence.listingPaused && <StatusBadge tone="rose">Bookings paused</StatusBadge>}
        </div>
        {licence.pending ? (
          <p className="rounded-lg bg-neutral-50 px-3 py-2 text-sm text-neutral-600 dark:bg-white/[0.04] dark:text-neutral-300">
            Your licence (valid to {pretty(licence.pending.expiryDate)}) is with Rehabify to check, sent {format(licence.pending.submittedAt, 'd MMM')}.
          </p>
        ) : (
          licence.lastRejected?.note && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:bg-rose-500/10 dark:text-rose-200">
              Your licence wasn’t accepted: {licence.lastRejected.note}
            </p>
          )
        )}
        {open ? (
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <label className="space-y-1 text-sm">
              <span className="text-xs font-medium">Licence number</span>
              <Input value={number} onChange={(e) => setNumber(e.target.value)} placeholder={licence.licenseNumber ?? ''} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="text-xs font-medium">Expiry date</span>
              <Input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
            </label>
            <Button onClick={() => void send()} disabled={busy || !expiry || number.trim().length < 3}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Send to check
            </Button>
            <p className="text-xs text-neutral-500 sm:col-span-3">First upload the licence as “MRTB licence” or “Practising licence” below.</p>
          </div>
        ) : (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setNumber(licence.licenseNumber ?? '')
              setExpiry('')
              setOpen(true)
            }}
          >
            {licence.expiryDate ? 'I’ve renewed my licence' : 'Send my licence to check'}
          </Button>
        )}
      </div>
    </SettingsSection>
  )
}
