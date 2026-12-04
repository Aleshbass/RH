'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format, formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Star, WhatsApp } from '@/components/icons'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { ChoiceChips } from '@/components/clinic/attendance/shared'
import { rowClass } from '@/components/clinic/formKit'
import { EmptyState, PageShell, Panel, StatTile, StatusBadge } from '@/components/clinic/ui'
import { formsApi } from '@/components/clinic/forms/formsApi'
import { errorText } from '@/components/clinic/hmo/hmoApi'
import { publicAppUrl } from '@/lib/public-app-url'
import { playSound } from '@/lib/sounds'

type RecallRow = {
  patientId: Id<'users'>
  name: string
  firstName: string | null
  phone: string | null
  lastVisit: number
  lastService: string
  clinicianName: string | null
  visits: number
  inCare: boolean
  lastContacted: number | null
}

const recallRef = makeFunctionReference<'query', { weeks: number }, { rows: RecallRow[]; total: number } | null>('clinicGrowth:getRecallList')
const reviewRef = makeFunctionReference<
  'query',
  Record<string, never>,
  {
    reviewLink: string | null
    publicSlug: string | null
    rows: { patientId: Id<'users'>; name: string; firstName: string | null; phone: string | null; lastVisit: number; visits: number }[]
  } | null
>('clinicGrowth:getReviewCandidates')
const feedbackRef = makeFunctionReference<
  'query',
  Record<string, never>,
  { responses: number; score: number | null; average: number | null; comments: { at: number; score: number | null; text: string; patientId: Id<'users'> }[] } | null
>('clinicGrowth:getFeedbackSummary')
const logRef = makeFunctionReference<
  'mutation',
  { patientId: Id<'users'>; kind: 'recall' | 'review'; channel: 'whatsapp' | 'form' | 'call' | 'other' },
  { success: boolean }
>('clinicGrowth:logOutreach')

const WEEKS = [
  { value: 6, label: '6 weeks' },
  { value: 13, label: '3 months' },
  { value: 26, label: '6 months' },
  { value: 52, label: 'A year' },
]

const wa = (phone: string | null, text: string) => {
  const digits = (phone ?? '').replace(/\D/g, '')
  const to = digits.startsWith('0') ? `234${digits.slice(1)}` : digits
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`
}

/**
 * Patients › Recall & reviews: patients not seen for a while (invite them back), recent patients
 * to ask for a review or feedback, and what patients said.
 */
export default function RecallPage() {
  const { canUse, clinicName, requireFullAccess } = useClinicAccess()
  const allowed = canUse('patients')
  const [weeks, setWeeks] = useState(13)
  const recall = useQuery(recallRef, allowed ? { weeks } : 'skip')
  const reviews = useQuery(reviewRef, allowed ? {} : 'skip')
  const feedback = useQuery(feedbackRef, allowed ? {} : 'skip')
  const forms = useQuery(formsApi.listForms, allowed ? {} : 'skip')
  const log = useMutation(logRef)
  const sendForms = useMutation(formsApi.sendForms)
  const feedbackForm = (forms ?? []).find((f) => f.active && f.fields.some((field) => field.purpose === 'recommend'))
  const bookLink = reviews?.publicSlug ? `${publicAppUrl()}/c/${reviews.publicSlug}` : null

  if (!allowed) {
    return (
      <PageShell title="Recall & reviews">
        <Panel>
          <EmptyState icon={<Star className="h-8 w-8" />} title="Your role doesn't include Patients" description="Ask the clinic owner for access." />
        </Panel>
      </PageShell>
    )
  }

  const contact = (patientId: Id<'users'>, kind: 'recall' | 'review', channel: 'whatsapp' | 'form' | 'call') =>
    log({ patientId, kind, channel }).catch(() => undefined)

  const sendFeedback = async (row: { patientId: Id<'users'>; name: string; phone: string | null; firstName: string | null }) => {
    if (!feedbackForm || !requireFullAccess('Send feedback form')) return
    try {
      const result = await sendForms({ patientId: row.patientId, formIds: [feedbackForm._id] })
      await contact(row.patientId, 'review', 'form')
      playSound('send')
      const link = result.links[0]?.url
      toast.success(`Feedback form sent to ${row.name}`, {
        description: link && row.phone ? 'Opening WhatsApp so they see it now.' : 'They get it by email and in the app.',
      })
      if (link && row.phone) {
        window.open(
          wa(row.phone, `Hello ${row.firstName ?? ''}, thank you for choosing ${clinicName ?? 'us'}. Could you tell us how we did? It takes two minutes: ${link}`),
          '_blank'
        )
      }
    } catch (err) {
      toast.error(errorText(err, 'Could not send the form.'))
    }
  }

  return (
    <PageShell
      title="Recall & reviews"
      description="Invite back patients you haven't seen for a while, and ask happy patients for a review."
      info="Messages open in WhatsApp from your phone, already written, so you can change them before sending. Each one is noted so nobody gets asked twice."
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label="Not seen for a while" value={recall?.total ?? '…'} hint={`Nothing booked, ${WEEKS.find((w) => w.value === weeks)?.label.toLowerCase()} or more`} />
        <StatTile
          label="Recommend score"
          value={feedback?.score ?? '—'}
          hint={feedback?.responses ? `${feedback.responses} answers in 90 days · average ${feedback.average}/10` : 'From the feedback form'}
          tone="green"
        />
        <StatTile label="Ready to ask for a review" value={reviews?.rows.length ?? '…'} hint="Seen in the last 3 weeks" />
      </div>

      <Panel title="Not seen for a while" actions={<ChoiceChips label="Not seen for" value={weeks} options={WEEKS} onChange={setWeeks} />}>
        {recall === undefined ? (
          <Skeleton className="m-5 h-24 rounded-xl" />
        ) : !recall || recall.rows.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-pt-muted sm:px-6">Everyone has been seen recently or has a visit booked.</p>
        ) : (
          <ul className="divide-y divide-pt-line">
            {recall.rows.map((row) => (
              <li key={row.patientId} className={rowClass}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/dashboard/clinic/patients/${row.patientId}`} className="truncate text-sm font-medium text-pt-ink hover:underline">
                      {row.name}
                    </Link>
                    {row.inCare && <StatusBadge tone="blue">In care</StatusBadge>}
                    {row.lastContacted && <StatusBadge>Contacted {formatDistanceToNow(row.lastContacted, { addSuffix: true })}</StatusBadge>}
                  </div>
                  <p className="truncate text-xs text-pt-muted">
                    Last seen {format(row.lastVisit, 'd MMM yyyy')} · {row.visits} visit{row.visits === 1 ? '' : 's'}
                    {row.clinicianName ? ` · ${row.clinicianName}` : ''}
                  </p>
                </div>
                {row.phone && (
                  <Button asChild size="sm" variant="outline" className="h-8 shrink-0">
                    <a
                      href={wa(
                        row.phone,
                        `Hello ${row.firstName ?? ''}, this is ${clinicName ?? 'your clinic'}. It's been a while since your last visit. How are you doing? If you'd like a check-up, reply here${bookLink ? ` or book at ${bookLink}` : ''}.`
                      )}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => void contact(row.patientId, 'recall', 'whatsapp')}
                    >
                      <WhatsApp className="mr-1 h-3.5 w-3.5" />
                      Invite back
                    </a>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel
        title="Ask for a review"
        description={
          reviews?.reviewLink
            ? 'Patients seen recently. Ask in person or on WhatsApp; the feedback form also offers your review link to anyone who rates you 9 or 10.'
            : 'Add your Google review link in Clinic settings › Public page to send it from here.'
        }
      >
        {reviews === undefined ? (
          <Skeleton className="m-5 h-24 rounded-xl" />
        ) : !reviews || reviews.rows.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-pt-muted sm:px-6">Nobody to ask right now. Patients show here after a couple of visits.</p>
        ) : (
          <ul className="divide-y divide-pt-line">
            {reviews.rows.map((row) => (
              <li key={row.patientId} className={rowClass}>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-pt-ink">{row.name}</p>
                  <p className="text-xs text-pt-muted">
                    Last seen {format(row.lastVisit, 'd MMM')} · {row.visits} visits
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-1">
                  {feedbackForm && (
                    <Button size="sm" variant="outline" className="h-8" onClick={() => void sendFeedback(row)}>
                      Feedback form
                    </Button>
                  )}
                  {reviews.reviewLink && row.phone && (
                    <Button asChild size="sm" variant="outline" className="h-8">
                      <a
                        href={wa(
                          row.phone,
                          `Hello ${row.firstName ?? ''}, thank you for choosing ${clinicName ?? 'us'}. If we've helped, would you leave us a short Google review? It helps others find us: ${reviews.reviewLink}`
                        )}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => void contact(row.patientId, 'review', 'whatsapp')}
                      >
                        <Star className="mr-1 h-3.5 w-3.5" />
                        Review
                      </a>
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {forms && !feedbackForm && (
          <p className="px-5 pb-4 text-xs text-pt-muted sm:px-6">
            Add the ready-made “How was your care?” form in <Link href="/dashboard/clinic/forms" className="underline">Forms</Link> to send feedback forms from here.
          </p>
        )}
      </Panel>

      {feedback && feedback.comments.length > 0 && (
        <Panel title="What patients said" description="Last 90 days, from the feedback form.">
          <ul className="divide-y divide-pt-line">
            {feedback.comments.map((c, i) => (
              <li key={i} className={rowClass}>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-pt-ink">{c.text}</p>
                  <p className="text-xs text-pt-muted">{format(c.at, 'd MMM yyyy')}</p>
                </div>
                {c.score !== null && <StatusBadge tone={c.score >= 9 ? 'green' : c.score <= 6 ? 'red' : 'neutral'}>{c.score}/10</StatusBadge>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </PageShell>
  )
}
