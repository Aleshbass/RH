'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format, formatDistanceToNowStrict } from 'date-fns'
import { toast } from 'sonner'
import { AlertTriangle, Phone, Stethoscope, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { AdminPage, EmptyState, FilterChips, PageHeader, Panel, StatusBadge, tableWrapClass } from '@/components/admin/ui'

type CaseRow = {
  caseRef: string
  org: { name: string; orgNumber: string } | null
  trigger: 'engine' | 'member_request' | 'followup_rule' | 'urgent'
  priority: 'urgent' | 'high' | 'normal' | 'low'
  mode: string
  status: string
  slaDueAt: number | null
  createdAt: number
  isDemo: boolean
}
type CaseDetail = {
  caseRef: string
  status: string
  priority: CaseRow['priority']
  trigger: CaseRow['trigger']
  mode: string
  isDemo: boolean
  slaDueAt: number | null
  createdAt: number
  org: { name: string; orgNumber: string; emergencyNumber: string | null } | null
  patientNumber: string | null
  enroleeRef: string | null
  phone: string | null
  contactPreference: { channel: string; bestTime?: string } | null
  summary: { subjective?: string[]; objective?: string[]; assessment?: string[]; plan?: string[]; reasonCodes?: string[]; pathway?: { id: string; version: string } } | null
  disposition: string | null
}
type Disposition = 'resolved' | 'sent_to_autonomous_plan' | 'referred' | 'unable_to_contact'

// Plain references: the generated api type is at TypeScript's depth limit (TS2589)
const refs = {
  list: makeFunctionReference<'query', { view: 'open' | 'closed'; includeDemo?: boolean }, CaseRow[]>('careCasesAdmin:adminListCases'),
  open: makeFunctionReference<'mutation', { caseRef: string }, CaseDetail>('careCasesAdmin:adminOpenCase'),
  update: makeFunctionReference<'mutation', { caseRef: string; status: 'contacted' | 'resolved' | 'cancelled'; disposition?: Disposition }, { ok: true }>(
    'careCasesAdmin:adminUpdateCase'
  ),
}

const errorText = (e: unknown) => {
  const data = (e as { data?: unknown })?.data
  return typeof data === 'string' ? data : 'Something went wrong. Please try again.'
}
const PRIORITY_TONE = { urgent: 'red', high: 'amber', normal: 'neutral', low: 'neutral' } as const
const TRIGGER_TEXT: Record<CaseRow['trigger'], string> = {
  urgent: 'Urgent',
  engine: 'Check outcome',
  member_request: 'Asked for a person',
  followup_rule: 'Follow-up',
}
const CHANNEL_TEXT: Record<string, string> = { whatsapp_call: 'WhatsApp call', video: 'Video call', in_person: 'At a clinic', home: 'Home visit' }
const DISPOSITIONS: { value: Disposition; label: string }[] = [
  { value: 'resolved', label: 'Resolved' },
  { value: 'referred', label: 'Referred on' },
  { value: 'sent_to_autonomous_plan', label: 'Sent to the self-guided plan' },
  { value: 'unable_to_contact', label: "Couldn't reach them" },
]

/**
 * Admin › Care cases (Rehabify Care, P7): members who need a physiotherapist or urgent help, from
 * their checks. Urgent first, then by when they're due. Opening a case shows the member's number
 * and the answers, and is recorded in the audit log. The full clinician console comes with P9.
 */
export default function CareCasesPage() {
  const [view, setView] = useState<'open' | 'closed'>('open')
  const [includeDemo, setIncludeDemo] = useState(false)
  const rows = useQuery(refs.list, { view, includeDemo })
  const [opened, setOpened] = useState<CaseDetail | null>(null)
  const open = useMutation(refs.open)

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Rehabify Care"
        title="Care cases"
        description="Members whose check needs a physiotherapist, or urgent help. Urgent cases: call within the hour."
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <FilterChips value={view} onChange={setView} options={[{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }]} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={includeDemo} onChange={(e) => setIncludeDemo(e.target.checked)} className="h-4 w-4 accent-rh-lime" />
          Show demo cases
        </label>
      </div>
      {rows === undefined ? (
        <Skeleton className="h-40 w-full" />
      ) : rows.length === 0 ? (
        <EmptyState icon={<Stethoscope />} title={view === 'open' ? 'No open cases' : 'No closed cases yet'} description="Cases appear here when a member's check needs a person." />
      ) : (
        <Panel title={`${rows.length} ${view === 'open' ? 'open' : 'closed'} case${rows.length === 1 ? '' : 's'}`}>
          <div className={tableWrapClass}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="px-5 py-2">Case</th>
                  <th className="px-3 py-2">Why</th>
                  <th className="px-3 py-2">Priority</th>
                  <th className="px-3 py-2">HMO</th>
                  <th className="px-3 py-2">{view === 'open' ? 'Due' : 'Opened'}</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const overdue = view === 'open' && c.slaDueAt !== null && c.slaDueAt < Date.now()
                  return (
                    <tr key={c.caseRef} className="border-b">
                      <td className="px-5 py-2.5 font-mono">
                        {c.caseRef}
                        {c.isDemo && <span className="ml-2 text-xs text-neutral-500">demo</span>}
                      </td>
                      <td className="px-3 py-2.5">{TRIGGER_TEXT[c.trigger]}</td>
                      <td className="px-3 py-2.5">
                        <StatusBadge tone={PRIORITY_TONE[c.priority]}>{c.priority}</StatusBadge>
                      </td>
                      <td className="px-3 py-2.5">{c.org ? `${c.org.name} (${c.org.orgNumber})` : 'Public demo'}</td>
                      <td className={`px-3 py-2.5 ${overdue ? 'font-semibold text-[#be123c]' : ''}`}>
                        {view === 'open' && c.slaDueAt
                          ? `${overdue ? 'Overdue by ' : 'In '}${formatDistanceToNowStrict(c.slaDueAt)}`
                          : format(c.createdAt, 'd MMM yyyy, HH:mm')}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Button size="sm" variant="outline" onClick={() => open({ caseRef: c.caseRef }).then(setOpened, (e) => toast.error(errorText(e)))}>
                          Open
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      {opened && <CaseDrawer detail={opened} onClose={() => setOpened(null)} />}
    </AdminPage>
  )
}

function CaseDrawer({ detail, onClose }: { detail: CaseDetail; onClose: () => void }) {
  const update = useMutation(refs.update)
  const [disposition, setDisposition] = useState<Disposition>('resolved')
  const [busy, setBusy] = useState(false)
  const closed = detail.status === 'resolved' || detail.status === 'cancelled'
  const act = async (status: 'contacted' | 'resolved') => {
    setBusy(true)
    try {
      await update({ caseRef: detail.caseRef, status, disposition: status === 'resolved' ? disposition : undefined })
      toast.success(status === 'contacted' ? 'Marked as contacted' : 'Case closed')
      onClose()
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const section = (title: string, lines?: string[]) =>
    lines && lines.length > 0 ? (
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{title}</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
          {lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      </div>
    ) : null

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Case ${detail.caseRef}`}
        onClick={(e) => e.stopPropagation()}
        className="h-full w-full max-w-lg overflow-y-auto bg-white p-6 shadow-xl dark:bg-neutral-950"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-sm text-neutral-500">{detail.caseRef}</p>
            <h2 className="text-xl font-semibold">{TRIGGER_TEXT[detail.trigger]}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-2 hover:bg-black/5">
            <X className="h-5 w-5" />
          </button>
        </div>
        {detail.priority === 'urgent' && !closed && (
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-rh-blush px-3 py-2 text-sm font-medium text-[#be123c]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Urgent: call the member now. If you can&apos;t reach them, try again and note it.
          </p>
        )}
        <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <div>
            <dt className="text-neutral-500">Patient</dt>
            <dd className="font-mono">{detail.patientNumber ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-neutral-500">HMO</dt>
            <dd>{detail.org ? `${detail.org.name} · member ${detail.enroleeRef ?? '—'}` : 'Public demo'}</dd>
          </div>
          <div>
            <dt className="text-neutral-500">Phone</dt>
            <dd>
              {detail.phone ? (
                <a href={`tel:${detail.phone}`} className="inline-flex items-center gap-1 font-semibold underline">
                  <Phone className="h-3.5 w-3.5" /> {detail.phone}
                </a>
              ) : (
                '—'
              )}
            </dd>
          </div>
          <div>
            <dt className="text-neutral-500">How to contact</dt>
            <dd>
              {detail.contactPreference
                ? `${CHANNEL_TEXT[detail.contactPreference.channel] ?? detail.contactPreference.channel}${detail.contactPreference.bestTime ? `, ${detail.contactPreference.bestTime}` : ''}`
                : `${detail.mode.replace('_', ' ')}`}
            </dd>
          </div>
          <div>
            <dt className="text-neutral-500">Opened</dt>
            <dd>{format(detail.createdAt, 'd MMM yyyy, HH:mm')}</dd>
          </div>
          <div>
            <dt className="text-neutral-500">Status</dt>
            <dd>{detail.status}{detail.disposition ? ` (${detail.disposition.replace(/_/g, ' ')})` : ''}</dd>
          </div>
        </dl>
        <div className="mt-6 space-y-4 rounded-2xl bg-rh-canvas p-4 dark:bg-white/[0.04]">
          <p className="text-sm font-semibold">Handover from the check (rules-based, no AI)</p>
          {section('What the member said', detail.summary?.subjective)}
          {section('Movement check', detail.summary?.objective)}
          {section('Outcome', detail.summary?.assessment)}
          {section('Plan', detail.summary?.plan)}
          {detail.summary?.reasonCodes?.length ? <p className="font-mono text-xs text-neutral-500">{detail.summary.reasonCodes.join(' · ')}</p> : null}
          {detail.summary?.pathway && (
            <p className="text-xs text-neutral-500">
              Pathway {detail.summary.pathway.id} v{detail.summary.pathway.version}
            </p>
          )}
        </div>
        {!closed && (
          <div className="mt-6 space-y-3">
            <Button className="w-full" variant="outline" disabled={busy || detail.status === 'contacted'} onClick={() => act('contacted')}>
              {detail.status === 'contacted' ? 'Contacted' : 'Mark as contacted'}
            </Button>
            <div className="flex gap-2">
              <select value={disposition} onChange={(e) => setDisposition(e.target.value as Disposition)} className="h-10 flex-1 rounded-lg border px-3 text-sm dark:bg-neutral-900">
                {DISPOSITIONS.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
              <Button disabled={busy} onClick={() => act('resolved')}>
                Close case
              </Button>
            </div>
          </div>
        )}
      </aside>
    </div>
  )
}
