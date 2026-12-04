'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { format, formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ClipboardList, Copy, Printer, Send, WhatsApp } from '@/components/icons'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { FormDrawer, rowClass } from '@/components/clinic/formKit'
import { EmptyState, Panel, StatusBadge } from '@/components/clinic/ui'
import { errorText } from '@/components/clinic/hmo/hmoApi'
import { FormAnswers } from '@/components/forms/FormAnswers'
import { ReportPrintPortal } from '@/components/reports/ReportPrintPortal'
import { playSound } from '@/lib/sounds'
import { formsApi, formsWhatsAppLink, type PatientFormRow } from './formsApi'

/** Choose forms and send them; then share the links on WhatsApp (they're also emailed and in the app). */
export function SendFormsDrawer({
  open,
  onClose,
  patientId,
  patientName,
}: {
  open: boolean
  onClose: () => void
  patientId: Id<'users'>
  patientName: string
}) {
  const { clinicName } = useClinicAccess()
  const forms = useQuery(formsApi.listForms, open ? {} : 'skip')
  const send = useMutation(formsApi.sendForms)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ links: { title: string; url: string }[]; emailed: boolean; phone: string | null; firstName: string | null } | null>(null)
  const active = (forms ?? []).filter((f) => f.active)

  const close = () => {
    setPicked(new Set())
    setResult(null)
    onClose()
  }

  const submit = async () => {
    setBusy(true)
    try {
      const sent = await send({ patientId, formIds: [...picked] as Id<'clinicForms'>[] })
      playSound('send')
      setResult(sent)
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not send the forms.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDrawer
      open={open}
      onClose={close}
      title={result ? 'Forms ready' : 'Send forms'}
      description={patientName}
      submitLabel={result ? undefined : `Send ${picked.size || ''} form${picked.size === 1 ? '' : 's'}`}
      onSubmit={result ? undefined : submit}
      busy={busy}
      disabled={picked.size === 0}
      extraFooter={result ? <Button onClick={close}>Done</Button> : undefined}
    >
      {result ? (
        <div className="space-y-3">
          <p className="text-sm text-pt-ink">
            {result.emailed ? 'Emailed and in their app. ' : 'In their app. '}Send the links on WhatsApp too, so they see them now.
          </p>
          {result.phone && (
            <Button asChild className="w-full">
              <a href={formsWhatsAppLink(result.phone, result.firstName, clinicName, result.links)} target="_blank" rel="noreferrer">
                <WhatsApp className="mr-1.5 h-4 w-4" />
                Send on WhatsApp
              </a>
            </Button>
          )}
          <ul className="space-y-2">
            {result.links.map((link) => (
              <li key={link.url} className="flex items-center gap-2 rounded-xl bg-pt-sunken px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-sm text-pt-ink">{link.title}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7"
                  onClick={async () => {
                    await navigator.clipboard.writeText(link.url)
                    toast.success('Link copied')
                  }}
                >
                  <Copy className="mr-1 h-3.5 w-3.5" />
                  Copy
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : forms === undefined ? (
        <p className="text-sm text-pt-muted">Loading…</p>
      ) : active.length === 0 ? (
        <p className="rounded-xl bg-pt-sunken px-4 py-3 text-sm text-pt-muted">No forms yet. Add them under Forms &amp; letters (ready-made intake and consent forms are there).</p>
      ) : (
        <ul className="divide-y divide-pt-line rounded-2xl border border-pt-line">
          {active.map((form) => (
            <li key={form._id}>
              <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-pt-ink"
                  checked={picked.has(form._id)}
                  onChange={(e) =>
                    setPicked((prev) => {
                      const next = new Set(prev)
                      if (e.target.checked) next.add(form._id)
                      else next.delete(form._id)
                      return next
                    })
                  }
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-pt-ink">{form.title}</span>
                  <span className="block text-xs text-pt-muted">
                    {form.kind === 'consent' ? 'Consent' : form.kind === 'intake' ? 'Intake' : 'Form'}
                    {form.requireSignature ? ' · signed' : ''}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </FormDrawer>
  )
}

/** The patient's forms on their clinic record: what's waiting, what's signed, and the answers. */
export function PatientFormsPanel({ patientId, patientName }: { patientId: Id<'users'>; patientName: string }) {
  const { requireFullAccess, clinicName } = useClinicAccess()
  const rows = useQuery(formsApi.getPatientForms, { patientId })
  const cancel = useMutation(formsApi.cancelFormRequest)
  const [sending, setSending] = useState(false)
  const [viewing, setViewing] = useState<PatientFormRow | null>(null)

  if (rows === undefined) return <Skeleton className="h-32 rounded-3xl bg-pt-sunken" />
  if (rows === null) return null

  const withdraw = async (row: PatientFormRow) => {
    if (!requireFullAccess('Withdraw form')) return
    if (!window.confirm(`Withdraw ${row.title}? The link stops working.`)) return
    try {
      await cancel({ requestId: row._id })
      toast.success('Form withdrawn')
    } catch (err) {
      toast.error(errorText(err, 'Could not withdraw the form.'))
    }
  }

  return (
    <>
      <Panel
        title="Forms"
        description="Intake and consent forms they fill in from a link."
        actions={
          <Button size="sm" variant="outline" className="h-9" onClick={() => requireFullAccess('Send forms', () => setSending(true))}>
            <Send className="mr-1.5 h-4 w-4" />
            Send forms
          </Button>
        }
      >
        {rows.length === 0 ? (
          <EmptyState icon={<ClipboardList />} title="No forms yet" description="Forms marked “send before the first visit” go by themselves when their first visit is booked." />
        ) : (
          <ul className="divide-y divide-pt-line">
            {rows.map((row) => (
              <li key={row._id} className={rowClass}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-medium text-pt-ink">{row.title}</p>
                    {row.status === 'completed' ? (
                      <StatusBadge tone="green">{row.signatureName ? 'Signed' : 'Filled in'}</StatusBadge>
                    ) : row.status === 'sent' ? (
                      <StatusBadge tone="blue">Waiting</StatusBadge>
                    ) : (
                      <StatusBadge>Withdrawn</StatusBadge>
                    )}
                    {row.redFlags.length > 0 && <StatusBadge tone="red">Warning signs</StatusBadge>}
                  </div>
                  <p className="text-xs text-pt-muted">
                    {row.completedAt
                      ? `Done ${format(row.completedAt, 'd MMM yyyy')}`
                      : `Sent ${formatDistanceToNow(row.sentAt, { addSuffix: true })}${row.auto ? ' (before first visit)' : ''}`}
                  </p>
                </div>
                {row.status === 'completed' ? (
                  <Button size="sm" variant="outline" className="h-8" onClick={() => setViewing(row)}>
                    View
                  </Button>
                ) : row.status === 'sent' && row.link ? (
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8"
                      onClick={async () => {
                        await navigator.clipboard.writeText(row.link!)
                        toast.success('Link copied')
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" className="h-8 text-pt-muted" onClick={() => void withdraw(row)}>
                      Withdraw
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <SendFormsDrawer open={sending} onClose={() => setSending(false)} patientId={patientId} patientName={patientName} />

      <FormDrawer
        open={viewing !== null}
        onClose={() => setViewing(null)}
        title={viewing?.title ?? ''}
        description={patientName}
        wide
        extraFooter={
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="mr-1.5 h-4 w-4" />
            Print or PDF
          </Button>
        }
      >
        {viewing && (
          <FormAnswers
            snapshot={viewing.snapshot}
            answers={viewing.answers}
            signatureName={viewing.signatureName}
            signatureDrawing={viewing.signatureDrawing}
            completedAt={viewing.completedAt}
            documentHash={viewing.documentHash}
            redFlags={viewing.redFlags}
          />
        )}
      </FormDrawer>
      {viewing && (
        <ReportPrintPortal>
          <div style={{ fontFamily: 'Arial, Helvetica, sans-serif', color: '#111' }}>
            <p style={{ fontSize: 12, color: '#555' }}>{clinicName}</p>
            <h1 style={{ fontSize: 18, fontWeight: 700, margin: '4px 0 2px' }}>{viewing.title}</h1>
            <p style={{ fontSize: 12, marginBottom: 12 }}>{patientName}</p>
            <FormAnswers
              snapshot={viewing.snapshot}
              answers={viewing.answers}
              signatureName={viewing.signatureName}
              signatureDrawing={viewing.signatureDrawing}
              completedAt={viewing.completedAt}
              documentHash={viewing.documentHash}
              redFlags={viewing.redFlags}
            />
          </div>
        </ReportPrintPortal>
      )}
    </>
  )
}
