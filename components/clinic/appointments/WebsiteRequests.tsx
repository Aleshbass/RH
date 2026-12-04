'use client'

import { useState } from 'react'
import { makeFunctionReference } from 'convex/server'
import { useMutation, useQuery } from 'convex/react'
import { format, formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { CalendarPlus, Phone, WhatsApp } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Panel, StatusBadge, primaryButtonClass } from '@/components/clinic/ui'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { FormDrawer, Field, selectClass } from '@/components/clinic/formKit'
import { friendlyError, useClinicianOptions } from '@/components/clinic/patients/patient-record-shared'
import { playSound } from '@/lib/sounds'

type WebRequest = {
  _id: Id<'clinicWebRequests'>
  name: string
  phone: string
  email: string | null
  service: string | null
  requestedStart: number | null
  durationMinutes: number | null
  message: string | null
  createdAt: number
}

const listRef = makeFunctionReference<'query', Record<string, never>, WebRequest[]>('clinicPublic:listWebRequests')
const resolveRef = makeFunctionReference<
  'mutation',
  { requestId: Id<'clinicWebRequests'>; outcome: 'book' | 'declined'; clinicianId?: Id<'users'> },
  { patientId: Id<'users'> | null }
>('clinicPublic:resolveWebRequest')

const waLink = (phone: string, text: string) => `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`

/**
 * Requests from the clinic's public page (/c/<link>). "Book" adds them as a patient with the
 * clinician chosen and opens the booking form at the time they picked.
 */
export function WebsiteRequests({
  clinicName,
  onBook,
}: {
  clinicName: string | null
  onBook: (patientId: string, clinicianId: string | null, start?: number, name?: string) => void
}) {
  const requests = useQuery(listRef, {})
  const resolve = useMutation(resolveRef)
  const clinicians = useClinicianOptions()
  // An independent physio books every request with themselves: no clinician to choose
  const { requireFullAccess, isSoloPractice } = useClinicAccess()
  const [booking, setBooking] = useState<WebRequest | null>(null)
  const [clinicianId, setClinicianId] = useState('')
  const [busy, setBusy] = useState(false)

  if (!requests || requests.length === 0) return null

  const book = async () => {
    if (!booking || (!clinicianId && !isSoloPractice)) return
    setBusy(true)
    try {
      const { patientId } = await resolve({
        requestId: booking._id,
        outcome: 'book',
        clinicianId: isSoloPractice ? undefined : (clinicianId as Id<'users'>),
      })
      playSound('success')
      setBooking(null)
      if (patientId) onBook(patientId, isSoloPractice ? null : clinicianId, booking.requestedStart ?? undefined, booking.name)
      else if (isSoloPractice) toast.success('They already have a Rehabify account, so they were invited to join your list.')
    } catch (err) {
      playSound('error')
      toast.error(friendlyError(err, 'Could not add them. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  const decline = async (request: WebRequest) => {
    if (!requireFullAccess('Answer request')) return
    if (!window.confirm(`Close ${request.name}'s request without booking? Let them know first.`)) return
    try {
      await resolve({ requestId: request._id, outcome: 'declined' })
      playSound('reject')
      toast.success('Request closed')
    } catch (err) {
      toast.error(friendlyError(err, 'Could not close the request.'))
    }
  }

  return (
    <Panel
      title="Website requests"
      description="From your public page. Call or WhatsApp them to confirm, then book it."
      actions={<StatusBadge tone="ink">{requests.length}</StatusBadge>}
    >
      <ul className="divide-y divide-pt-line">
        {requests.map((request) => {
          const when = request.requestedStart ? format(request.requestedStart, "EEE d MMM 'at' h:mm a") : null
          const hello = `Hello ${request.name.split(' ')[0]}, this is ${clinicName ?? 'the clinic'}. Thank you for your booking request${when ? ` for ${when}` : ''}.`
          return (
            <li key={request._id} className="flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center sm:px-6">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-pt-ink">
                  {request.name}
                  <span className="font-normal text-pt-muted"> · {request.phone}</span>
                </p>
                <p className="truncate text-xs text-pt-muted">
                  {[request.service, when ?? 'No time picked', request.message].filter(Boolean).join(' · ')}
                </p>
                <p className="text-xs text-pt-faint">{formatDistanceToNow(request.createdAt, { addSuffix: true })}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm" variant="outline" className="h-8">
                  <a href={`tel:${request.phone}`}>
                    <Phone className="mr-1 h-3.5 w-3.5" />
                    Call
                  </a>
                </Button>
                <Button asChild size="sm" variant="outline" className="h-8">
                  <a href={waLink(request.phone, hello)} target="_blank" rel="noreferrer">
                    <WhatsApp className="mr-1 h-3.5 w-3.5" />
                    WhatsApp
                  </a>
                </Button>
                <Button
                  size="sm"
                  className={`${primaryButtonClass} h-8`}
                  onClick={() =>
                    requireFullAccess('Book appointment', () => {
                      setClinicianId(clinicians.defaultId ?? '')
                      setBooking(request)
                    })
                  }
                >
                  <CalendarPlus className="mr-1 h-3.5 w-3.5" />
                  Book
                </Button>
                <Button size="sm" variant="ghost" className="h-8 text-pt-muted" onClick={() => void decline(request)}>
                  Close
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
      <FormDrawer
        open={booking !== null}
        onClose={() => setBooking(null)}
        title={`Book ${booking?.name ?? ''}`}
        description={
          isSoloPractice
            ? "They're added to your patients, then the booking form opens at the time they picked."
            : "They're added to your patients with this clinician, then the booking form opens at the time they picked."
        }
        submitLabel="Add and book"
        onSubmit={book}
        busy={busy}
        disabled={!clinicianId && !isSoloPractice}
      >
        {!isSoloPractice && (
        <Field label="Clinician">
          <select value={clinicianId} onChange={(e) => setClinicianId(e.target.value)} className={selectClass}>
            <option value="">Choose a clinician</option>
            {clinicians.options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        )}
      </FormDrawer>
    </Panel>
  )
}
