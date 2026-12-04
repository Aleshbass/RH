'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { primaryButtonClass, StatusBadge } from '@/components/physio/ui'
import { fieldHintClass, fieldLabelClass, SettingsPageHeader, SettingsSection } from '@/components/physio/SettingsUI'
import type { Id } from '@/convex/_generated/dataModel'

type Severity = 'low' | 'medium' | 'high' | 'critical'

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const reportRef = makeFunctionReference<
  'mutation',
  { title: string; description: string; severity: Severity; occurredAt?: number; appointmentId?: Id<'appointments'> },
  { id: Id<'incidents'> }
>('incidents:reportClinical')
const visitsRef = makeFunctionReference<'query', Record<string, never>, { _id: Id<'appointments'>; startTime: number; patient: string }[]>('incidents:myRecentVisits')
const mineRef = makeFunctionReference<
  'query',
  Record<string, never>,
  { _id: Id<'incidents'>; title: string; severity: Severity; status: 'open' | 'investigating' | 'closed'; awareAt: number; outcome: string | null }[]
>('incidents:myReports')

const SEVERITIES: { value: Severity; label: string; hint: string }[] = [
  { value: 'low', label: 'Low', hint: 'A near miss, no harm' },
  { value: 'medium', label: 'Medium', hint: 'Minor harm, or it could have been worse' },
  { value: 'high', label: 'High', hint: 'Harm that needed treatment' },
  { value: 'critical', label: 'Critical', hint: 'Serious harm or an emergency' },
]
const selectClass = 'h-10 w-full rounded-xl border border-black/10 bg-white px-3 text-sm dark:border-white/10 dark:bg-white/[0.04]'

/**
 * Settings › Report an incident: a fall, a bad reaction, a near miss, an aggressive visitor.
 * Rehabify's team is alerted straight away and follows it up (convex/incidents.ts).
 */
export default function ReportIncidentPage() {
  const report = useMutation(reportRef)
  const visits = useQuery(visitsRef, {})
  const mine = useQuery(mineRef, {})
  const [form, setForm] = useState({ title: '', description: '', severity: 'low' as Severity, visit: '', when: '' })
  const [saving, setSaving] = useState(false)

  const submit = async () => {
    setSaving(true)
    try {
      await report({
        title: form.title,
        description: form.description,
        severity: form.severity,
        appointmentId: form.visit ? (form.visit as Id<'appointments'>) : undefined,
        occurredAt: form.when ? new Date(form.when).getTime() : undefined,
      })
      toast.success('Reported. Rehabify’s team will follow it up.')
      setForm({ title: '', description: '', severity: 'low', visit: '', when: '' })
    } catch (err) {
      toast.error((err as { data?: string })?.data ?? 'Couldn’t send that. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <SettingsPageHeader
        title="Report an incident"
        description="A fall, a bad reaction to treatment, a near miss, or anything unsafe at a visit. If someone needs help now, call emergency services first."
      />

      <SettingsSection footer={<Button className={primaryButtonClass} disabled={saving || form.title.trim().length < 3 || form.description.trim().length < 10} onClick={() => void submit()}>Send report</Button>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5 sm:col-span-2">
            <span className={fieldLabelClass}>What happened, in a few words</span>
            <Input value={form.title} maxLength={140} placeholder="e.g. Patient felt faint during exercises" onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label className="space-y-1.5 sm:col-span-2">
            <span className={fieldLabelClass}>Details</span>
            <textarea
              rows={5}
              maxLength={5000}
              className="w-full rounded-xl border border-black/10 bg-white p-3 text-sm dark:border-white/10 dark:bg-white/[0.04]"
              placeholder="What happened, what you did, how the patient is now, and anyone else involved"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </label>
          <label className="space-y-1.5">
            <span className={fieldLabelClass}>How serious</span>
            <select className={selectClass} value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value as Severity })}>
              {SEVERITIES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}: {s.hint}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5">
            <span className={fieldLabelClass}>When</span>
            <Input type="datetime-local" value={form.when} max={format(new Date(), "yyyy-MM-dd'T'HH:mm")} onChange={(e) => setForm({ ...form, when: e.target.value })} />
            <p className={fieldHintClass}>Leave empty if it was just now.</p>
          </label>
          <label className="space-y-1.5 sm:col-span-2">
            <span className={fieldLabelClass}>At a visit (optional)</span>
            <select className={selectClass} value={form.visit} onChange={(e) => setForm({ ...form, visit: e.target.value })}>
              <option value="">Not at a visit, or not listed</option>
              {(visits ?? []).map((v) => (
                <option key={v._id} value={v._id}>
                  {format(v.startTime, 'EEE d MMM, HH:mm')} · {v.patient}
                </option>
              ))}
            </select>
            <p className={fieldHintClass}>Your visits from the last 30 days.</p>
          </label>
        </div>
      </SettingsSection>

      <SettingsSection title="Your reports">
        {mine === undefined ? (
          <Skeleton className="h-16 rounded-xl" />
        ) : mine.length === 0 ? (
          <p className="text-sm text-neutral-500">None yet.</p>
        ) : (
          <ul className="divide-y divide-black/[0.05] text-sm dark:divide-white/[0.06]">
            {mine.map((r) => (
              <li key={r._id} className="py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{r.title}</span>
                  <StatusBadge tone={r.status === 'closed' ? 'green' : 'amber'}>{r.status === 'closed' ? 'Closed' : r.status === 'investigating' ? 'Being looked at' : 'Received'}</StatusBadge>
                  <span className="text-xs text-neutral-500">{format(r.awareAt, 'd MMM yyyy')}</span>
                </div>
                {r.outcome && <p className="mt-1 text-xs text-neutral-500">Outcome: {r.outcome}</p>}
              </li>
            ))}
          </ul>
        )}
      </SettingsSection>
    </div>
  )
}
