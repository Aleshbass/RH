'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { toast } from 'sonner'
import { AdminPage, EmptyState, PageHeader, Panel, StatusBadge, checkboxClass, fieldClass, primaryButtonClass, softButtonClass, textareaFieldClass } from '@/components/admin/ui'
import { LoadingBlock } from '@/components/admin/partners/shared'
import { Activity } from '@/components/icons'
import { cn } from '@/lib/utils'
import { COMPONENT_NAMES, INCIDENT_STATUS_LABEL, formatWat, type StatusIncident } from '@/components/status/statusTypes'

type AdminData = {
  components: Array<{ id: string; name: string; status: 'operational' | 'degraded' | 'outage' | null; checkedAt: number | null; detail: string | null; latencyMs: number | null }>
  incidents: Array<StatusIncident & { notifyPartners: boolean; createdBy: string | null }>
}
type Impact = StatusIncident['impact']
type IncidentStatus = StatusIncident['status']

const listRef = makeFunctionReference<'query', Record<string, never>, AdminData>('statusPage:adminListIncidents')
const createRef = makeFunctionReference<'mutation', {
  title: string
  impact: Impact
  status: IncidentStatus
  components: string[]
  message: string
  scheduledFor?: number
  scheduledUntil?: number
  notifyPartners: boolean
}>('statusPage:adminCreateIncident')
const updateRef = makeFunctionReference<'mutation', { incidentId: string; status: IncidentStatus; message: string }>('statusPage:adminPostIncidentUpdate')
const deleteRef = makeFunctionReference<'mutation', { incidentId: string }>('statusPage:adminDeleteIncident')
const runRef = makeFunctionReference<'mutation', Record<string, never>>('statusPage:adminRunChecksNow')

const TONE = { operational: 'green', degraded: 'amber', outage: 'red' } as const
const err = (e: unknown) => (e instanceof Error ? e.message.replace(/^.*ConvexError: /, '').split('\n')[0] : 'Something went wrong')

/** Admin › Status: what the public status page shows, and incidents/maintenance written by the team. */
export function AdminStatus() {
  const data = useQuery(listRef, {})
  const runNow = useMutation(runRef)
  const [composing, setComposing] = useState(false)

  return (
    <AdminPage>
      <PageHeader
        title="Status page"
        description="Live checks every 5 minutes, plus incidents and maintenance you post. Public at status.physioaroundme.com and /status."
        actions={
          <div className="flex gap-2">
            <a href="/status" target="_blank" rel="noreferrer" className={cn(softButtonClass, 'px-3.5 py-2 text-sm font-medium')}>
              Open public page
            </a>
            <button
              type="button"
              className={cn(softButtonClass, 'px-3.5 py-2 text-sm font-medium')}
              onClick={() => runNow({}).then(() => toast.success('Checks started. Results appear in a few seconds.'), (e) => toast.error(err(e)))}
            >
              Run checks now
            </button>
            <button type="button" className={cn(primaryButtonClass, 'px-3.5 py-2 text-sm font-semibold')} onClick={() => setComposing(true)}>
              New incident
            </button>
          </div>
        }
      />

      {data === undefined ? (
        <LoadingBlock />
      ) : (
        <>
          <Panel title="Automatic checks">
            <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              {data.components.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-rh-ink dark:text-white">{c.name}</p>
                    <p className="text-xs text-neutral-500">
                      {c.checkedAt ? `Checked ${formatWat(c.checkedAt)}` : 'Not checked yet'}
                      {c.latencyMs ? ` · ${c.latencyMs} ms` : ''}
                      {c.detail ? ` · ${c.detail}` : ''}
                    </p>
                  </div>
                  <StatusBadge tone={c.status ? TONE[c.status] : 'neutral'}>{c.status ?? 'no data'}</StatusBadge>
                </li>
              ))}
            </ul>
          </Panel>

          {composing && <NewIncident onClose={() => setComposing(false)} />}

          <Panel title="Incidents and maintenance">
            {data.incidents.length === 0 ? (
              <EmptyState icon={<Activity className="h-5 w-5" />} title="Nothing posted yet" description="Post an incident when partners or patients are affected, or schedule maintenance ahead of time." />
            ) : (
              <div className="space-y-4">
                {data.incidents.map((i) => (
                  <IncidentRow key={i.id} incident={i} />
                ))}
              </div>
            )}
          </Panel>
        </>
      )}
    </AdminPage>
  )
}

function ComponentPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {Object.entries(COMPONENT_NAMES).map(([id, name]) => {
        const on = value.includes(id)
        return (
          <label key={id} className={cn('flex items-center gap-2 rounded-xl border px-3 py-2 text-sm cursor-pointer', on ? 'border-rh-lime bg-rh-honeydew' : 'border-black/10')}>
            <input type="checkbox" className={checkboxClass} checked={on} onChange={() => onChange(on ? value.filter((x) => x !== id) : [...value, id])} />
            {name}
          </label>
        )
      })}
    </div>
  )
}

function NewIncident({ onClose }: { onClose: () => void }) {
  const create = useMutation(createRef)
  const [title, setTitle] = useState('')
  const [impact, setImpact] = useState<Impact>('minor')
  const [status, setStatus] = useState<IncidentStatus>('investigating')
  const [components, setComponents] = useState<string[]>(['api'])
  const [message, setMessage] = useState('')
  const [from, setFrom] = useState('')
  const [until, setUntil] = useState('')
  const [notify, setNotify] = useState(false)
  const [saving, setSaving] = useState(false)
  const maintenance = impact === 'maintenance'

  const submit = async () => {
    setSaving(true)
    try {
      await create({
        title,
        impact,
        status: maintenance ? 'scheduled' : status,
        components,
        message,
        scheduledFor: maintenance && from ? new Date(from).getTime() : undefined,
        scheduledUntil: maintenance && until ? new Date(until).getTime() : undefined,
        notifyPartners: notify,
      })
      toast.success(maintenance ? 'Maintenance scheduled' : 'Incident posted')
      onClose()
    } catch (e) {
      toast.error(err(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Panel title="New incident or maintenance">
      <div className="space-y-4">
        <label className="block space-y-1.5 text-sm font-medium">
          Title (public)
          <input className={fieldClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Partner API errors for some requests" maxLength={140} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1.5 text-sm font-medium">
            Impact
            <select className={fieldClass} value={impact} onChange={(e) => setImpact(e.target.value as Impact)}>
              <option value="minor">Minor: slow or some errors</option>
              <option value="major">Major: a feature is down</option>
              <option value="critical">Critical: most things are down</option>
              <option value="maintenance">Scheduled maintenance</option>
            </select>
          </label>
          {!maintenance && (
            <label className="block space-y-1.5 text-sm font-medium">
              Stage
              <select className={fieldClass} value={status} onChange={(e) => setStatus(e.target.value as IncidentStatus)}>
                <option value="investigating">Investigating</option>
                <option value="identified">Identified</option>
                <option value="monitoring">Monitoring</option>
              </select>
            </label>
          )}
        </div>
        {maintenance && (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5 text-sm font-medium">
              Starts
              <input type="datetime-local" className={fieldClass} value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="block space-y-1.5 text-sm font-medium">
              Ends
              <input type="datetime-local" className={fieldClass} value={until} onChange={(e) => setUntil(e.target.value)} />
            </label>
          </div>
        )}
        <div className="space-y-1.5 text-sm font-medium">
          Affected
          <ComponentPicker value={components} onChange={setComponents} />
        </div>
        <label className="block space-y-1.5 text-sm font-medium">
          First update (public)
          <textarea rows={4} className={textareaFieldClass} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="What people see, what's affected, and what they should do." />
        </label>
        <label className="flex items-start gap-2.5 text-sm">
          <input type="checkbox" className={cn(checkboxClass, 'mt-0.5')} checked={notify} onChange={(e) => setNotify(e.target.checked)} />
          <span>Email approved partners&apos; technical contacts now, and again when it&apos;s resolved</span>
        </label>
        <div className="flex gap-2">
          <button type="button" disabled={saving} onClick={submit} className={cn(primaryButtonClass, 'px-4 py-2 text-sm font-semibold disabled:opacity-60')}>
            {saving ? 'Posting…' : maintenance ? 'Schedule' : 'Post incident'}
          </button>
          <button type="button" onClick={onClose} className={cn(softButtonClass, 'px-4 py-2 text-sm font-medium')}>
            Cancel
          </button>
        </div>
      </div>
    </Panel>
  )
}

function IncidentRow({ incident }: { incident: AdminData['incidents'][number] }) {
  const post = useMutation(updateRef)
  const remove = useMutation(deleteRef)
  const [status, setStatus] = useState<IncidentStatus>(incident.status === 'scheduled' ? 'scheduled' : 'monitoring')
  const [message, setMessage] = useState('')
  const open = incident.status !== 'resolved'

  return (
    <div className="rounded-xl border border-black/[0.06] p-4 space-y-3 dark:border-white/[0.08]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium text-rh-ink dark:text-white">{incident.title}</p>
          <p className="text-xs text-neutral-500">
            {incident.impact} · {incident.components.map((c) => COMPONENT_NAMES[c] ?? c).join(', ')} · started {formatWat(incident.startedAt)}
            {incident.notifyPartners ? ' · partners emailed' : ''}
          </p>
        </div>
        <StatusBadge tone={open ? (incident.impact === 'maintenance' ? 'teal' : 'amber') : 'green'}>{INCIDENT_STATUS_LABEL[incident.status]}</StatusBadge>
      </div>
      <ol className="space-y-2 text-sm">
        {incident.updates.map((u, idx) => (
          <li key={idx}>
            <span className="text-xs font-semibold">{INCIDENT_STATUS_LABEL[u.status] ?? u.status}</span>
            <span className="text-xs text-neutral-500"> · {formatWat(u.at)}</span>
            <p className="whitespace-pre-line text-neutral-700 dark:text-neutral-300">{u.body}</p>
          </li>
        ))}
      </ol>
      {open && (
        <div className="space-y-2 border-t border-black/[0.05] pt-3 dark:border-white/[0.06]">
          <div className="flex flex-col gap-2 sm:flex-row">
            <select className={cn(fieldClass, 'sm:w-44')} value={status} onChange={(e) => setStatus(e.target.value as IncidentStatus)}>
              {incident.impact === 'maintenance' && <option value="scheduled">Scheduled / in progress</option>}
              <option value="investigating">Investigating</option>
              <option value="identified">Identified</option>
              <option value="monitoring">Monitoring</option>
              <option value="resolved">Resolved</option>
            </select>
            <input className={fieldClass} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Public update" />
            <button
              type="button"
              className={cn(primaryButtonClass, 'px-4 py-2 text-sm font-semibold shrink-0')}
              onClick={() =>
                post({ incidentId: incident.id, status, message }).then(
                  () => {
                    setMessage('')
                    toast.success('Update posted')
                  },
                  (e) => toast.error(err(e))
                )
              }
            >
              Post update
            </button>
          </div>
        </div>
      )}
      <button
        type="button"
        className="text-xs text-neutral-500 underline underline-offset-2 hover:text-rose-600"
        onClick={() => {
          if (window.confirm('Delete this incident from the public page? Use this only for mistakes.')) {
            remove({ incidentId: incident.id }).then(() => toast.success('Deleted'), (e) => toast.error(err(e)))
          }
        }}
      >
        Delete (mistakes only)
      </button>
    </div>
  )
}
