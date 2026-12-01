'use client'

import { useEffect, useState } from 'react'
import { useAction, useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { ConvexError } from 'convex/values'
import { toast } from 'sonner'
import { Loader2 } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { AdminPage, EmptyState, PageHeader, Panel, StatTile, StatusBadge, primaryButtonClass, softButtonClass, tableWrapClass } from '@/components/admin/ui'
import { BODY_MAX, TITLE_MAX } from '@/lib/nudges/catalogue'
import { cn } from '@/lib/utils'

type Mode = 'off' | 'test' | 'live'
type Settings = { mode: Mode; testEmails: string[]; weeklyCap: number; holdoutPct: number; autoWrite: boolean; requireApproval: boolean }
type Variant = {
  id: string
  title: string
  body: string
  status: 'approved' | 'trial' | 'draft' | 'retired'
  source: 'starter' | 'ai' | 'admin'
  note: string | null
  sent: number
  opened: number
  acted: number
}
type Nudge = {
  key: string
  label: string
  purpose: string
  placeholders: string[]
  enabled: boolean
  sent: number
  opened: number
  acted: number
  heldOut: number
  heldOutActed: number
  variants: Variant[]
}
type Overview = {
  settings: Settings
  reach: number
  aiReady: boolean
  nudges: Nudge[]
  recent: { id: string; physio: string; key: string; sentAt: number; heldOut: boolean; opened: boolean; acted: boolean }[]
}
type PreviewRow = { physio: string; email: string | null; key: string | null; title: string | null; body: string | null; reason: string | null }

// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
const overviewRef = makeFunctionReference<'query', Record<string, never>, Overview>('nudges:adminOverview')
const previewRef = makeFunctionReference<'query', Record<string, never>, PreviewRow[]>('nudges:adminPreview')
const saveRef = makeFunctionReference<'mutation', Settings & { disabledKeys: string[] }, { ok: boolean }>('nudges:adminSaveSettings')
const setStatusRef = makeFunctionReference<'mutation', { variantId: string; status: 'approved' | 'trial' | 'retired' }, { ok: boolean }>(
  'nudges:adminSetVariantStatus'
)
const addRef = makeFunctionReference<'mutation', { key: string; title: string; body: string }, { ok: boolean }>('nudges:adminAddVariant')
const testRef = makeFunctionReference<'mutation', { key: string; variantId?: string }, { title: string; body: string }>('nudges:adminSendTest')
const writeRef = makeFunctionReference<'action', { key: string }, { added: number; status: 'trial' | 'draft' }>('nudges:adminWriteVersions')

const errorText = (error: unknown, fallback: string) =>
  error instanceof ConvexError && typeof error.data === 'string' ? error.data : fallback
const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '—')
const when = (ms: number) => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: 'off', label: 'Off', hint: 'Nothing is sent.' },
  { id: 'test', label: 'Test', hint: 'Only the emails listed below, with the real rules.' },
  { id: 'live', label: 'Live', hint: 'Every physio with phone notifications on.' },
]

const STATUS_TONE = { approved: 'green', trial: 'teal', draft: 'amber', retired: 'neutral' } as const
const STATUS_LABEL = { approved: 'In use', trial: 'On trial', draft: 'Waiting for you', retired: 'Retired' } as const
const SOURCE_LABEL = { starter: 'Starter', ai: 'AI', admin: 'Admin' } as const

/**
 * Admin › Nudges: friendly phone nudges that bring physios back for the next useful thing
 * (convex/nudges.ts). Mode, limits, a preview of who'd get what, each nudge's wording and results.
 */
export default function AdminNudgesPage() {
  const data = useQuery(overviewRef, {})
  const save = useMutation(saveRef)
  const [form, setForm] = useState<(Settings & { emails: string }) | null>(null)
  const [saving, setSaving] = useState(false)
  const [showPreview, setShowPreview] = useState(false)

  useEffect(() => {
    if (data && form === null) setForm({ ...data.settings, emails: data.settings.testEmails.join('\n') })
  }, [data, form])

  if (!data || !form) {
    return (
      <AdminPage>
        <Skeleton className="h-10 w-64 rounded-xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </AdminPage>
    )
  }

  const disabledKeys = data.nudges.filter((n) => !n.enabled).map((n) => n.key)
  const persist = async (next: Settings, disabled: string[], message = 'Saved') => {
    setSaving(true)
    try {
      await save({ ...next, disabledKeys: disabled })
      toast.success(message)
    } catch (error) {
      toast.error(errorText(error, 'Couldn’t save. Try again.'))
    } finally {
      setSaving(false)
    }
  }
  const settingsFromForm = (): Settings => ({
    mode: form.mode,
    testEmails: form.emails.split(/[\s,;]+/).filter(Boolean),
    weeklyCap: form.weeklyCap,
    holdoutPct: form.holdoutPct,
    autoWrite: form.autoWrite,
    requireApproval: form.requireApproval,
  })

  const totals = data.nudges.reduce(
    (t, n) => ({ sent: t.sent + n.sent, opened: t.opened + n.opened, acted: t.acted + n.acted, held: t.held + n.heldOut, heldActed: t.heldActed + n.heldOutActed }),
    { sent: 0, opened: 0, acted: 0, held: 0, heldActed: 0 }
  )

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Rehabify Physios"
        title="Nudges"
        description="Friendly phone nudges that bring physios back for the next useful thing: notes to write, a setup step, a first patient or programme. At most one a day, three a week."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Physios who can get them" value={data.reach} hint="Phone notifications on" />
        <StatTile label="Sent (30 days)" value={totals.sent} />
        <StatTile label="Opened" value={pct(totals.opened, totals.sent)} hint="Tapped the nudge" />
        <StatTile
          label="Did the thing"
          value={pct(totals.acted, totals.sent)}
          hint={totals.held ? `Without a nudge: ${pct(totals.heldActed, totals.held)}` : 'Within two days'}
          info="Held-out physios were eligible but not sent a nudge. The gap between the two numbers is what nudges change."
        />
      </div>

      <Panel title="How it runs" description="Changes apply from the next hourly run.">
        <div className="space-y-5 p-5">
          <div className="space-y-2">
            <Label className="text-sm font-medium">Mode</Label>
            <div className="flex flex-wrap gap-2">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setForm({ ...form, mode: m.id })}
                  className={cn(
                    'rounded-xl border px-4 py-2 text-left text-sm transition',
                    form.mode === m.id ? 'border-rh-ink bg-rh-lime font-semibold text-rh-ink' : 'border-black/10 hover:bg-black/[0.03] dark:border-white/10'
                  )}
                >
                  <span className="block">{m.label}</span>
                  <span className="block text-xs font-normal opacity-70">{m.hint}</span>
                </button>
              ))}
            </div>
          </div>

          {form.mode === 'test' && (
            <div className="space-y-1.5">
              <Label className="text-sm font-medium">Test physios (emails)</Label>
              <Textarea
                rows={3}
                value={form.emails}
                onChange={(e) => setForm({ ...form, emails: e.target.value })}
                placeholder="physio@example.com"
              />
              <p className="text-xs text-neutral-500">Physio accounts only, one per line. They get real nudges on their own clock.</p>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-sm font-medium">Most per physio, per week</Label>
              <Input
                type="number"
                min={1}
                max={5}
                value={form.weeklyCap}
                onChange={(e) => setForm({ ...form, weeklyCap: Number(e.target.value) || 1 })}
              />
              <p className="text-xs text-neutral-500">1 to 5. Never more than one a day, never on Sundays.</p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium">Held out to measure (%)</Label>
              <Input
                type="number"
                min={0}
                max={50}
                value={form.holdoutPct}
                onChange={(e) => setForm({ ...form, holdoutPct: Number(e.target.value) || 0 })}
              />
              <p className="text-xs text-neutral-500">In Live mode, this share of nudges is logged but not sent.</p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium">AI writes new versions every Monday</p>
                <p className="text-xs text-neutral-500">
                  Each version must pass the wording rules and a separate AI reviewer, then goes on trial in about 1 in 4 sends. It’s kept if it does as well
                  as the rest, and retired if it does badly. {data.aiReady ? '' : 'The AI key isn’t set on this deployment.'}
                </p>
              </div>
              <Switch checked={form.autoWrite} onCheckedChange={(on) => setForm({ ...form, autoWrite: on })} aria-label="AI writes new versions" />
            </div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium">Ask me before new versions go out</p>
                <p className="text-xs text-neutral-500">Off: checked versions go on trial by themselves. On: they wait here for you.</p>
              </div>
              <Switch
                checked={form.requireApproval}
                onCheckedChange={(on) => setForm({ ...form, requireApproval: on })}
                aria-label="Ask before new versions go out"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button className={primaryButtonClass} disabled={saving} onClick={() => void persist(settingsFromForm(), disabledKeys)}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save
            </Button>
            <Button variant="outline" className={softButtonClass} onClick={() => setShowPreview((s) => !s)}>
              {showPreview ? 'Hide preview' : 'Who would get what now'}
            </Button>
          </div>
        </div>
      </Panel>

      {showPreview && <PreviewPanel />}

      {data.nudges.map((nudge) => (
        <NudgePanel
          key={nudge.key}
          nudge={nudge}
          aiReady={data.aiReady}
          onToggle={(on) =>
            void persist(
              settingsFromForm(),
              on ? disabledKeys.filter((k) => k !== nudge.key) : [...disabledKeys, nudge.key],
              on ? `${nudge.label}: on` : `${nudge.label}: off`
            )
          }
        />
      ))}

      <Panel title="Latest">
        {data.recent.length === 0 ? (
          <EmptyState title="No nudges yet" description="They appear here after the first hourly run that finds something to send." />
        ) : (
          <div className={tableWrapClass}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="px-5 py-2">Physio</th>
                  <th className="px-3 py-2">Nudge</th>
                  <th className="px-3 py-2">When</th>
                  <th className="px-3 py-2">Result</th>
                </tr>
              </thead>
              <tbody>
                {data.recent.map((r) => (
                  <tr key={r.id} className="border-b last:border-0">
                    <td className="px-5 py-2">{r.physio}</td>
                    <td className="px-3 py-2">{data.nudges.find((n) => n.key === r.key)?.label ?? r.key}</td>
                    <td className="px-3 py-2 text-neutral-500">{when(r.sentAt)}</td>
                    <td className="px-3 py-2">
                      {r.heldOut ? (
                        <StatusBadge>Held out</StatusBadge>
                      ) : r.acted ? (
                        <StatusBadge tone="green">Did it</StatusBadge>
                      ) : r.opened ? (
                        <StatusBadge tone="teal">Opened</StatusBadge>
                      ) : (
                        <StatusBadge>Sent</StatusBadge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </AdminPage>
  )
}

function PreviewPanel() {
  const rows = useQuery(previewRef, {})
  return (
    <Panel title="Who would get what now" description="As if it were each physio’s sending time. Nothing is sent from here.">
      {!rows ? (
        <div className="p-5">
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState title="No physios with phone notifications on" />
      ) : (
        <div className={tableWrapClass}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="px-5 py-2">Physio</th>
                <th className="px-3 py-2">Would get</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.email}-${i}`} className="border-b align-top last:border-0">
                  <td className="px-5 py-2">
                    <p className="font-medium">{r.physio}</p>
                    {r.email && <p className="text-xs text-neutral-500">{r.email}</p>}
                  </td>
                  <td className="px-3 py-2">
                    {r.key ? (
                      <>
                        <p className="font-medium">{r.title}</p>
                        <p className="text-neutral-600 dark:text-neutral-300">{r.body}</p>
                      </>
                    ) : (
                      <p className="text-neutral-500">Nothing: {r.reason}</p>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

function NudgePanel({ nudge, aiReady, onToggle }: { nudge: Nudge; aiReady: boolean; onToggle: (on: boolean) => void }) {
  const setStatus = useMutation(setStatusRef)
  const add = useMutation(addRef)
  const sendTest = useMutation(testRef)
  const write = useAction(writeRef)
  const [busy, setBusy] = useState<string | null>(null)
  const [draft, setDraft] = useState({ title: '', body: '' })
  const [adding, setAdding] = useState(false)
  const [showRetired, setShowRetired] = useState(false)

  const run = async (id: string, job: () => Promise<unknown>, done?: string) => {
    setBusy(id)
    try {
      await job()
      if (done) toast.success(done)
    } catch (error) {
      toast.error(errorText(error, 'That didn’t work. Try again.'))
    } finally {
      setBusy(null)
    }
  }

  const visible = nudge.variants.filter((v) => showRetired || v.status !== 'retired')
  const retiredCount = nudge.variants.filter((v) => v.status === 'retired').length
  const starterOnly = nudge.variants.every((v) => v.id.startsWith('starter-'))

  return (
    <Panel
      title={nudge.label}
      description={nudge.purpose}
      actions={<Switch checked={nudge.enabled} onCheckedChange={onToggle} aria-label={`${nudge.label} on or off`} />}
    >
      <div className="space-y-4 p-5 pt-3">
        <div className="flex flex-wrap gap-2 text-xs">
          <StatusBadge>Sent {nudge.sent}</StatusBadge>
          <StatusBadge tone="teal">Opened {pct(nudge.opened, nudge.sent)}</StatusBadge>
          <StatusBadge tone="green">Did it {pct(nudge.acted, nudge.sent)}</StatusBadge>
          {nudge.heldOut > 0 && <StatusBadge>Without a nudge {pct(nudge.heldOutActed, nudge.heldOut)}</StatusBadge>}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={busy !== null}
            onClick={() =>
              void run('test', async () => {
                const sent = await sendTest({ key: nudge.key })
                toast.success('Sent to your phone', { description: `${sent.title}: ${sent.body}` })
              })
            }
          >
            {busy === 'test' && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
            Send a test to me
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={busy !== null || !aiReady}
            onClick={() =>
              void run('write', async () => {
                const result = await write({ key: nudge.key })
                if (result.added === 0) toast.info('No new version passed the checks this time. Try again.')
                else toast.success(`${result.added} new ${result.added === 1 ? 'version' : 'versions'} ${result.status === 'trial' ? 'on trial' : 'waiting for you'}`)
              })
            }
          >
            {busy === 'write' && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
            Write new versions with AI
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setAdding((a) => !a)}>
            {adding ? 'Cancel' : 'Write my own'}
          </Button>
        </div>

        {adding && (
          <div className="space-y-2 rounded-xl border border-black/10 p-3 dark:border-white/10">
            <Input
              placeholder={`Title (up to ${TITLE_MAX} characters)`}
              value={draft.title}
              maxLength={TITLE_MAX + 10}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
            <Textarea
              rows={2}
              placeholder={`Message (up to ${BODY_MAX} characters)`}
              value={draft.body}
              onChange={(e) => setDraft({ ...draft, body: e.target.value })}
            />
            <p className="text-xs text-neutral-500">
              You can use {nudge.placeholders.map((p) => `{${p}}`).join(', ')}. No patient names, clinical words, money or emoji.
            </p>
            <Button
              size="sm"
              className={primaryButtonClass}
              disabled={busy !== null}
              onClick={() =>
                void run(
                  'add',
                  async () => {
                    await add({ key: nudge.key, ...draft })
                    setDraft({ title: '', body: '' })
                    setAdding(false)
                  },
                  'Added and in use'
                )
              }
            >
              Add
            </Button>
          </div>
        )}

        <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
          {visible.map((v) => (
            <li key={v.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge tone={STATUS_TONE[v.status]}>{STATUS_LABEL[v.status]}</StatusBadge>
                  <StatusBadge>{SOURCE_LABEL[v.source]}</StatusBadge>
                  {v.sent > 0 && (
                    <span className="text-xs text-neutral-500">
                      {v.sent} sent · opened {pct(v.opened, v.sent)} · did it {pct(v.acted, v.sent)}
                    </span>
                  )}
                </div>
                <p className="text-sm font-medium">{v.title}</p>
                <p className="text-sm text-neutral-600 dark:text-neutral-300">{v.body}</p>
                {v.note && <p className="text-xs text-neutral-500">{v.note}</p>}
              </div>
              {!starterOnly && (
                <div className="flex shrink-0 flex-wrap gap-1.5">
                  {(v.status === 'trial' || v.status === 'draft') && (
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void run(v.id, () => setStatus({ variantId: v.id, status: 'approved' }), 'In use')}>
                      Use it
                    </Button>
                  )}
                  {v.status === 'draft' && (
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void run(v.id, () => setStatus({ variantId: v.id, status: 'trial' }), 'On trial')}>
                      Trial it
                    </Button>
                  )}
                  {v.status === 'retired' ? (
                    <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void run(v.id, () => setStatus({ variantId: v.id, status: 'approved' }), 'Back in use')}>
                      Bring back
                    </Button>
                  ) : (
                    <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void run(v.id, () => setStatus({ variantId: v.id, status: 'retired' }), 'Retired')}>
                      Retire
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
        {retiredCount > 0 && (
          <button type="button" className="text-xs text-neutral-500 underline underline-offset-2" onClick={() => setShowRetired((s) => !s)}>
            {showRetired ? 'Hide retired' : `Show ${retiredCount} retired`}
          </button>
        )}
      </div>
    </Panel>
  )
}
