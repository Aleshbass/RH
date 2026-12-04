'use client'

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { format, formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CalendarPlus, Plus, WhatsApp } from '@/components/icons'
import { ChoiceChips } from '@/components/clinic/attendance/shared'
import { Field, FormDrawer, inputClass, rowClass, selectClass } from '@/components/clinic/formKit'
import { Panel, StatusBadge } from '@/components/clinic/ui'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { errorText } from '@/components/clinic/hmo/hmoApi'
import { cn } from '@/lib/utils'
import { playSound } from '@/lib/sounds'
import { policiesApi, type WaitlistEntry } from './policiesApi'

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
const TIMES = [
  { value: 'any', label: 'Any time' },
  { value: 'morning', label: 'Morning' },
  { value: 'afternoon', label: 'Afternoon' },
  { value: 'evening', label: 'Evening' },
] as const

const prefText = (e: WaitlistEntry) =>
  [
    e.days.length ? e.days.map((d) => d.slice(0, 3).replace(/^./, (c) => c.toUpperCase())).join(', ') : 'Any day',
    e.timeOfDay === 'any' ? 'any time' : e.timeOfDay,
    e.clinicianName ? `with ${e.clinicianName}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

/**
 * Appointments › Waitlist: patients who want a time when one opens up. A cancellation that fits
 * someone shows at the top, with WhatsApp and Book.
 */
export function WaitlistPanel({
  patients,
  clinicians,
  clinicName,
  onBook,
}: {
  patients: { id: string; name: string }[]
  clinicians: { id: string; name: string }[]
  clinicName: string | null
  onBook: (patientId: string, clinicianId: string | null, start?: number) => void
}) {
  const { requireFullAccess } = useClinicAccess()
  const data = useQuery(policiesApi.getWaitlist, {})
  const add = useMutation(policiesApi.addToWaitlist)
  const close = useMutation(policiesApi.closeWaitlistEntry)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ patientId: '', clinicianId: '', days: [] as string[], timeOfDay: 'any' as WaitlistEntry['timeOfDay'], note: '' })
  const [busy, setBusy] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)

  // From the "a time opened up" notification (?waitlist=1)
  useEffect(() => {
    if (!data) return
    const params = new URLSearchParams(window.location.search)
    if (params.get('waitlist') !== '1') return
    params.delete('waitlist')
    const rest = params.toString()
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`)
    panelRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [data])

  if (!data) return null
  const byId = new Map(data.entries.map((e) => [e._id, e]))

  const submit = async () => {
    setBusy(true)
    try {
      await add({
        patientId: form.patientId as Id<'users'>,
        clinicianId: (form.clinicianId || undefined) as Id<'users'> | undefined,
        days: form.days,
        timeOfDay: form.timeOfDay,
        note: form.note || undefined,
      })
      playSound('success')
      toast.success('Added to the waitlist')
      setAdding(false)
    } catch (err) {
      toast.error(errorText(err, 'Could not add them.'))
    } finally {
      setBusy(false)
    }
  }

  const offerLink = (entry: WaitlistEntry, start: number, clinicianName: string) => {
    const digits = (entry.phone ?? '').replace(/\D/g, '')
    const to = digits.startsWith('0') ? `234${digits.slice(1)}` : digits
    const text = `Hello ${entry.patientName.split(' ')[0]}, this is ${clinicName ?? 'your clinic'}. A time has opened up: ${format(start, "EEEE d MMM 'at' h:mm a")} with ${clinicianName}. Would you like it? Reply YES and we'll book you in.`
    return `https://wa.me/${to}?text=${encodeURIComponent(text)}`
  }

  const bookFromWaitlist = async (entry: WaitlistEntry, clinicianId: string | null, start?: number) => {
    onBook(entry.patientId, clinicianId, start)
    try {
      await close({ entryId: entry._id, outcome: 'booked' })
    } catch {
      // The booking form is open either way; the entry can be removed by hand
    }
  }

  return (
    <div ref={panelRef} className="scroll-mt-20">
      <Panel
        title="Waitlist"
        description={data.entries.length ? `${data.entries.length} waiting for a time` : 'Patients who want a time when one opens up.'}
        actions={
          <Button size="sm" variant="outline" onClick={() => requireFullAccess('Waitlist', () => { setForm({ patientId: '', clinicianId: '', days: [], timeOfDay: 'any', note: '' }); setAdding(true) })}>
            <Plus className="mr-1.5 h-4 w-4" />
            Add
          </Button>
        }
      >
        {data.openings.length > 0 && (
          <div className="space-y-2 px-5 pb-3 sm:px-6">
            {data.openings.map((opening) => (
              <div key={opening.appointmentId} className="rounded-2xl border border-pt-line bg-pt-sunken/60 p-3">
                <p className="text-sm font-semibold text-pt-ink">
                  Free after a cancellation: {format(opening.start, "EEE d MMM, h:mm a")} with {opening.clinicianName}
                </p>
                <ul className="mt-2 space-y-1.5">
                  {opening.fits.map((id) => {
                    const entry = byId.get(id)
                    if (!entry) return null
                    return (
                      <li key={id} className="flex flex-wrap items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-sm text-pt-ink">{entry.patientName}</span>
                        {entry.phone && (
                          <Button asChild size="sm" variant="outline" className="h-8">
                            <a href={offerLink(entry, opening.start, opening.clinicianName)} target="_blank" rel="noreferrer">
                              <WhatsApp className="mr-1 h-3.5 w-3.5" />
                              Offer
                            </a>
                          </Button>
                        )}
                        <Button size="sm" className="h-8" onClick={() => requireFullAccess('Book appointment', () => void bookFromWaitlist(entry, opening.clinicianId, opening.start))}>
                          <CalendarPlus className="mr-1 h-3.5 w-3.5" />
                          Book
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
        {data.entries.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-pt-muted sm:px-6">Nobody waiting. When a patient wants an earlier time, add them here: cancellations that fit show up for you.</p>
        ) : (
          <ul className="divide-y divide-pt-line">
            {data.entries.map((entry) => (
              <li key={entry._id} className={rowClass}>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-pt-ink">{entry.patientName}</p>
                  <p className="truncate text-xs text-pt-muted">
                    {prefText(entry)}
                    {entry.note ? ` · ${entry.note}` : ''} · {formatDistanceToNow(entry.createdAt, { addSuffix: true })}
                  </p>
                </div>
                <Button size="sm" variant="ghost" className="h-8" onClick={() => requireFullAccess('Book appointment', () => void bookFromWaitlist(entry, entry.clinicianId))}>
                  Book
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 text-pt-muted"
                  onClick={() =>
                    requireFullAccess('Waitlist', async () => {
                      await close({ entryId: entry._id, outcome: 'removed' })
                      toast.success('Taken off the waitlist')
                    })
                  }
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <FormDrawer
        open={adding}
        onClose={() => setAdding(false)}
        title="Add to the waitlist"
        description="When a visit that fits is cancelled, it shows here and you're notified."
        submitLabel="Add"
        onSubmit={submit}
        busy={busy}
        disabled={!form.patientId}
      >
        <Field label="Patient">
          <select value={form.patientId} onChange={(e) => setForm({ ...form, patientId: e.target.value })} className={selectClass}>
            <option value="">Choose a patient</option>
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Clinician">
          <select value={form.clinicianId} onChange={(e) => setForm({ ...form, clinicianId: e.target.value })} className={selectClass}>
            <option value="">Any clinician</option>
            {clinicians.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Days" hint="None ticked: any day.">
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map((day) => {
              const on = form.days.includes(day)
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => setForm({ ...form, days: on ? form.days.filter((d) => d !== day) : [...form.days, day] })}
                  className={cn(
                    'rounded-full border px-3 py-1.5 text-sm font-medium',
                    on ? 'border-pt-ink bg-pt-primary text-pt-on-primary' : 'border-pt-line-strong bg-pt-surface text-pt-ink hover:bg-pt-hover'
                  )}
                >
                  {day.slice(0, 3).replace(/^./, (c) => c.toUpperCase())}
                </button>
              )
            })}
          </div>
        </Field>
        <Field label="Time of day">
          <ChoiceChips label="Time of day" value={form.timeOfDay} options={[...TIMES]} onChange={(timeOfDay) => setForm({ ...form, timeOfDay })} />
        </Field>
        <Field label="Note (optional)">
          <Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="e.g. Wants to come before work" className={inputClass} />
        </Field>
        {data.entries.some((e) => e.patientId === form.patientId) && <StatusBadge tone="amber">Already waiting</StatusBadge>}
      </FormDrawer>
    </div>
  )
}
