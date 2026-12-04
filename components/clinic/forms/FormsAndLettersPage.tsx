'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery } from 'convex/react'
import { formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ClipboardList, Copy, Loader2, Plus } from '@/components/icons'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { rowClass } from '@/components/clinic/formKit'
import { EmptyState, PageShell, Panel, StatusBadge, primaryButtonClass } from '@/components/clinic/ui'
import { errorText } from '@/components/clinic/hmo/hmoApi'
import { FormEditor } from '@/components/clinic/forms/FormEditor'
import { formsApi, type ClinicForm } from '@/components/clinic/forms/formsApi'
import { LetterTemplatesPanel } from '@/components/clinic/letters/LetterTemplatesPanel'
import { playSound } from '@/lib/sounds'

/**
 * Forms & letters: the practice's intake and consent forms (a clinic's, or an independent physio's own), what patients still have to fill in,
 * and what came back (warning signs first).
 */
export function FormsAndLettersPage({ patientHref }: { patientHref: (patientId: string) => string }) {
  const { canUse, requireFullAccess } = useClinicAccess()
  const forms = useQuery(formsApi.listForms, canUse('patients') ? {} : 'skip')
  const waiting = useQuery(formsApi.getWaitingForms, canUse('patients') ? {} : 'skip')
  const addStarters = useMutation(formsApi.addStarterForms)
  const [editing, setEditing] = useState<ClinicForm | 'new' | null>(null)
  const [adding, setAdding] = useState(false)

  if (!canUse('patients')) {
    return (
      <PageShell title="Forms & letters">
        <Panel>
          <EmptyState icon={<ClipboardList className="h-8 w-8" />} title="Your role doesn't include Patients" description="Ask the clinic owner for access." />
        </Panel>
      </PageShell>
    )
  }
  if (!forms || !waiting) {
    return (
      <PageShell title="Forms & letters">
        <Skeleton className="h-64 rounded-xl" />
      </PageShell>
    )
  }

  const addReadyMade = async () => {
    if (!requireFullAccess('Add forms')) return
    setAdding(true)
    try {
      const { added } = await addStarters({})
      playSound('success')
      toast.success(added ? `${added} ready-made form${added === 1 ? '' : 's'} added` : 'You have them all already', {
        description: added ? 'Read the consent wording and change anything that doesn’t fit your practice.' : undefined,
      })
    } catch (err) {
      toast.error(errorText(err, 'Could not add the forms.'))
    } finally {
      setAdding(false)
    }
  }

  return (
    <PageShell
      title="Forms & letters"
      description="Intake and consent forms patients fill in and sign from a link, before their visit."
      info="Forms marked “send before the first visit” go by themselves (app, email, and a link you can WhatsApp) when a new patient's first visit is booked. Send any form from a patient's record. Warning signs ticked on the intake form alert their clinician."
      actions={
        <>
          <Button size="sm" variant="outline" onClick={() => void addReadyMade()} disabled={adding}>
            {adding && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Add ready-made forms
          </Button>
          <Button size="sm" className={primaryButtonClass} onClick={() => requireFullAccess('New form', () => setEditing('new'))}>
            <Plus className="mr-1.5 h-4 w-4" />
            New form
          </Button>
        </>
      }
    >
      <Panel title="Your forms">
        {forms.length === 0 ? (
          <EmptyState
            icon={<ClipboardList className="h-8 w-8" />}
            title="No forms yet"
            description="Start with ready-made ones: a new patient form, consent to treatment, how you keep health information, and photo consent."
            action={
              <Button className={primaryButtonClass} onClick={() => void addReadyMade()} disabled={adding}>
                Add ready-made forms
              </Button>
            }
          />
        ) : (
          <ul className="divide-y divide-pt-line">
            {forms.map((form) => (
              <li key={form._id}>
                <button type="button" onClick={() => requireFullAccess('Edit form', () => setEditing(form))} className={`${rowClass} w-full text-left hover:bg-pt-hover`}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-pt-ink">{form.title}</p>
                    <p className="truncate text-xs text-pt-muted">
                      {form.fields.length} question{form.fields.length === 1 ? '' : 's'}
                      {form.consentText ? ' · consent' : ''}
                      {form.requireSignature ? ' · signed' : ''}
                    </p>
                  </div>
                  {form.autoSend && form.active && <StatusBadge tone="blue">Before first visit</StatusBadge>}
                  {!form.active && <StatusBadge>Not in use</StatusBadge>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {waiting.recentlyDone.some((r) => r.redFlags.length > 0) && (
        <Panel title="Warning signs ticked" description="Check these before the patient's visit.">
          <ul className="divide-y divide-pt-line">
            {waiting.recentlyDone
              .filter((r) => r.redFlags.length > 0)
              .map((r) => (
                <li key={r._id} className={rowClass}>
                  <div className="min-w-0 flex-1">
                    <Link href={patientHref(r.patientId)} className="text-sm font-medium text-pt-ink hover:underline">
                      {r.patientName}
                    </Link>
                    <p className="truncate text-xs text-pt-rose-fg">{r.redFlags.join('; ')}</p>
                  </div>
                </li>
              ))}
          </ul>
        </Panel>
      )}

      <Panel title="Waiting to be filled in" description={waiting.waiting.length ? 'Oldest last. A reminder on WhatsApp usually does it.' : undefined}>
        {waiting.waiting.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-pt-muted sm:px-6">Nothing waiting.</p>
        ) : (
          <ul className="divide-y divide-pt-line">
            {waiting.waiting.map((r) => (
              <li key={r._id} className={rowClass}>
                <div className="min-w-0 flex-1">
                  <Link href={patientHref(r.patientId)} className="text-sm font-medium text-pt-ink hover:underline">
                    {r.patientName}
                  </Link>
                  <p className="truncate text-xs text-pt-muted">
                    {r.title} · sent {formatDistanceToNow(r.sentAt, { addSuffix: true })}
                  </p>
                </div>
                {r.link && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8"
                    onClick={async () => {
                      await navigator.clipboard.writeText(r.link!)
                      toast.success('Link copied')
                    }}
                  >
                    <Copy className="mr-1 h-3.5 w-3.5" />
                    Link
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <LetterTemplatesPanel />

      <FormEditor open={editing !== null} onClose={() => setEditing(null)} form={editing === 'new' ? null : editing} />
    </PageShell>
  )
}
