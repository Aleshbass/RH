'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { CheckCircle, Loader2, Megaphone, Pause, Pencil, Play, Plus, Send, ShieldCheck, Users } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ConfirmDialog, EmptyState, Panel, StatusBadge, fieldClass, inputClass, primaryButtonClass, softButtonClass } from '@/components/admin/ui'
import { RehabifyId } from '@/components/shared/RehabifyId'
import { wellbeingRefs, type CampaignRow, type CampaignStatus } from './refs'
import { Counter, Field, LoadingRows, MODE_INFO, dayTime, dialogClass, errorText, usd } from './shared'

const STATUS: Record<CampaignStatus, { label: string; tone: 'neutral' | 'teal' | 'green' | 'amber' }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  scheduled: { label: 'Scheduled', tone: 'teal' },
  running: { label: 'Running', tone: 'green' },
  paused: { label: 'Paused', tone: 'amber' },
  done: { label: 'Finished', tone: 'neutral' },
}

const TEXT_MAX = 1000

type Draft = { id?: string; name: string; text: string; segmentId: string; contentId: string; startAt: string; endAt: string }

const pad = (n: number) => String(n).padStart(2, '0')
/** ms → the value a datetime-local field takes (the admin's own time zone) */
const toInput = (ms: number | null) => {
  if (!ms) return ''
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const fromInput = (value: string) => (value ? new Date(value).getTime() : undefined)

/** Campaigns: one message to a segment, approved first, each person gets it once at their usual time. */
export function CampaignsTab() {
  const campaigns = useQuery(wellbeingRefs.listCampaigns, {})
  const [draft, setDraft] = useState<Draft | null>(null)

  return (
    <>
      <Panel
        title="Campaigns"
        description="One message to a segment. Each person gets it once, at their usual time, between the start and the end, within their weekly limits."
        actions={
          <Button
            className={primaryButtonClass}
            size="sm"
            onClick={() => setDraft({ name: '', text: '', segmentId: '', contentId: '', startAt: '', endAt: '' })}
          >
            <Plus className="mr-1.5 h-4 w-4" />
            New campaign
          </Button>
        }
      >
        {campaigns === undefined ? (
          <LoadingRows />
        ) : campaigns.length === 0 ? (
          <EmptyState icon={<Megaphone />} title="No campaigns yet" description="For example, a hydration reminder to everyone in Lagos during a heatwave." />
        ) : (
          <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {campaigns.map((c) => (
              <CampaignItem
                key={c.id}
                campaign={c}
                onEdit={() =>
                  setDraft({
                    id: c.id,
                    name: c.name,
                    text: c.text,
                    segmentId: c.segmentId ?? '',
                    contentId: c.contentId ?? '',
                    startAt: toInput(c.startAt),
                    endAt: toInput(c.endAt),
                  })
                }
              />
            ))}
          </ul>
        )}
      </Panel>
      {draft && <CampaignEditor draft={draft} onChange={setDraft} onClose={() => setDraft(null)} />}
    </>
  )
}

function CampaignItem({ campaign: c, onEdit }: { campaign: CampaignRow; onEdit: () => void }) {
  const approve = useMutation(wellbeingRefs.approveCampaign)
  const setStatus = useMutation(wellbeingRefs.setCampaignStatus)
  const sendTest = useMutation(wellbeingRefs.sendTest)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<'approve' | 'finish' | null>(null)
  const [showAudience, setShowAudience] = useState(false)
  const st = STATUS[c.status]
  const active = c.status === 'running' || c.status === 'scheduled'

  const run = async (key: string, job: () => Promise<unknown>, done: string) => {
    setBusy(key)
    try {
      await job()
      toast.success(done)
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  const confirmAction = async () => {
    try {
      if (confirm === 'approve') {
        await approve({ id: c.id })
        toast.success('Approved. You can start it now.')
      } else if (confirm === 'finish') {
        await setStatus({ id: c.id, status: 'done' })
        toast.success('Finished. Anything still waiting to go was cancelled.')
      }
    } catch (e) {
      toast.error(errorText(e))
      throw e
    }
  }

  const now = Date.now()
  const when =
    c.startAt || c.endAt
      ? [c.startAt ? `${c.startAt > now ? 'Starts' : 'Started'} ${dayTime(c.startAt)}` : null, c.endAt ? `${c.endAt > now ? 'ends' : 'ended'} ${dayTime(c.endAt)}` : null]
          .filter(Boolean)
          .join(', ')
      : 'No start or end date'

  return (
    <li className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-semibold text-rh-ink dark:text-white">{c.name}</p>
            <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
            {c.approved ? <StatusBadge tone="green">Approved</StatusBadge> : <StatusBadge tone="amber">Needs approval</StatusBadge>}
          </div>
          <p className="text-xs text-neutral-500">
            {c.segmentName ?? 'Everyone opted in'} · {when}
            {c.contentId ? ' · with a library item' : ''}
          </p>
          <p className="whitespace-pre-line text-sm text-neutral-600 dark:text-neutral-300">{c.text}</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-500">
        <span>
          Sent <strong className="tabular-nums text-rh-ink dark:text-white">{c.stats.sent}</strong>
        </span>
        <span>
          Read <strong className="tabular-nums text-rh-ink dark:text-white">{c.stats.read}</strong>
        </span>
        <span>
          Replies <strong className="tabular-nums text-rh-ink dark:text-white">{c.stats.replied}</strong>
        </span>
        <span>
          Failed <strong className="tabular-nums text-rh-ink dark:text-white">{c.stats.failed}</strong>
        </span>
        <span>
          Skipped <strong className="tabular-nums text-rh-ink dark:text-white">{c.stats.skipped}</strong>
        </span>
        <span>
          Cost <strong className="tabular-nums text-rh-ink dark:text-white">{usd(c.stats.costUsd)}</strong>
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className="rounded-xl" disabled={c.status === 'running'} title={c.status === 'running' ? 'Pause it to edit' : undefined} onClick={onEdit}>
          <Pencil className="mr-1.5 h-3.5 w-3.5" />
          Edit
        </Button>
        {!c.approved && (
          <Button size="sm" className={primaryButtonClass} onClick={() => setConfirm('approve')}>
            <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
            Approve
          </Button>
        )}
        {c.approved && (c.status === 'draft' || c.status === 'paused') && (
          <Button size="sm" className={primaryButtonClass} disabled={busy !== null} onClick={() => void run('start', () => setStatus({ id: c.id, status: 'running' }), 'Started')}>
            {busy === 'start' ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Play className="mr-1.5 h-3.5 w-3.5" />}
            {c.status === 'paused' ? 'Carry on' : 'Start'}
          </Button>
        )}
        {active && (
          <Button size="sm" variant="outline" className="rounded-xl" disabled={busy !== null} onClick={() => void run('pause', () => setStatus({ id: c.id, status: 'paused' }), 'Paused')}>
            {busy === 'pause' ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Pause className="mr-1.5 h-3.5 w-3.5" />}
            Pause
          </Button>
        )}
        {(active || c.status === 'paused') && (
          <Button size="sm" variant="outline" className="rounded-xl" onClick={() => setConfirm('finish')}>
            <CheckCircle className="mr-1.5 h-3.5 w-3.5" />
            Finish
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          className={softButtonClass}
          disabled={busy !== null}
          onClick={() =>
            void run('test', () => sendTest({ campaignId: c.id }), 'Test queued for the test numbers that have opted in')
          }
        >
          {busy === 'test' ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1.5 h-3.5 w-3.5" />}
          Send test
        </Button>
        <Button size="sm" variant="ghost" className="rounded-xl" onClick={() => setShowAudience((s) => !s)}>
          <Users className="mr-1.5 h-3.5 w-3.5" />
          {showAudience ? 'Hide who would get it' : 'Who would get this now'}
        </Button>
      </div>

      {showAudience && <AudiencePreview segmentId={c.segmentId} />}

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm === 'approve' ? `Approve “${c.name}”?` : `Finish “${c.name}”?`}
        description={
          confirm === 'approve'
            ? 'Health wording has to be approved before it can go out. You confirm this is general wellbeing information, not personal medical advice, and that it’s right for this group. Any edit afterwards needs approving again.'
            : 'Nobody else gets it, and anything still waiting to go is cancelled.'
        }
        confirmLabel={confirm === 'approve' ? 'Approve' : 'Finish'}
        onConfirm={confirmAction}
      />
    </li>
  )
}

function AudiencePreview({ segmentId }: { segmentId: string | null }) {
  const data = useQuery(wellbeingRefs.campaignAudience, segmentId ? { segmentId } : {})
  if (data === undefined) {
    return (
      <p className="flex items-center gap-2 text-sm text-neutral-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Counting…
      </p>
    )
  }
  const mode = MODE_INFO[data.mode]
  return (
    <div className="space-y-2 rounded-xl bg-rh-canvas p-3 text-sm dark:bg-white/[0.04]">
      <p className="text-rh-ink dark:text-white">
        <strong className="tabular-nums">{data.count}</strong> {data.count === 1 ? 'person is' : 'people are'} opted in and in this segment.
      </p>
      {data.sample.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-neutral-500">For example</span>
          {data.sample.map((id, i) => (
            <RehabifyId key={`${id}-${i}`} value={id} />
          ))}
        </div>
      )}
      <p className="flex flex-wrap items-center gap-1.5 text-xs text-neutral-500">
        Mode <StatusBadge tone={mode.tone}>{mode.label}</StatusBadge>
        {data.mode === 'live' ? 'They can all get it.' : data.mode === 'test' ? 'Only test numbers among them get it.' : 'Nobody gets it until you switch on Test or Live.'}
      </p>
    </div>
  )
}

function CampaignEditor({ draft, onChange, onClose }: { draft: Draft; onChange: (d: Draft) => void; onClose: () => void }) {
  const save = useMutation(wellbeingRefs.saveCampaign)
  const segments = useQuery(wellbeingRefs.listSegments, {})
  const content = useQuery(wellbeingRefs.listContent, {})
  const [saving, setSaving] = useState(false)
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => onChange({ ...draft, [key]: value })
  const usable = (content ?? []).filter((c) => c.status !== 'retired' || c.id === draft.contentId)

  const submit = async () => {
    setSaving(true)
    try {
      const startAt = fromInput(draft.startAt)
      const endAt = fromInput(draft.endAt)
      await save({
        ...(draft.id ? { id: draft.id } : {}),
        name: draft.name,
        text: draft.text,
        ...(draft.segmentId ? { segmentId: draft.segmentId } : {}),
        ...(draft.contentId ? { contentId: draft.contentId } : {}),
        ...(startAt ? { startAt } : {}),
        ...(endAt ? { endAt } : {}),
      })
      toast.success(draft.id ? 'Saved. Approve it again before it can run.' : 'Campaign added. Approve it before it can run.')
      onClose()
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !saving && !o && onClose()}>
      <DialogContent className={`${dialogClass} sm:max-w-xl`}>
        <DialogHeader>
          <DialogTitle className="dark:text-white">{draft.id ? 'Edit campaign' : 'New campaign'}</DialogTitle>
          <DialogDescription>Saving takes away any earlier approval: health wording is approved as it finally reads.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label="Name" hint="Only admins see this. Paid messages use it as the topic line.">
            <Input value={draft.name} onChange={(e) => set('name', e.target.value)} maxLength={80} placeholder="e.g. Heatwave water reminder" className={inputClass} />
          </Field>
          <Field
            label={
              <span className="flex items-center justify-between">
                Message <Counter value={draft.text} max={TEXT_MAX} />
              </span>
            }
            hint="Write {name} for their first name and {city} for their city. General wellbeing only: no diagnosis or treatment advice."
          >
            <Textarea rows={5} value={draft.text} onChange={(e) => set('text', e.target.value)} className={inputClass} placeholder="Hi {name}, it’s hot in {city} this week…" />
          </Field>
          <Field label="Who gets it">
            <select className={fieldClass} value={draft.segmentId} onChange={(e) => set('segmentId', e.target.value)}>
              <option value="">Everyone opted in</option>
              {(segments ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.count})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Library item (optional)" hint="Adds its picture, video or audio and its buttons. It must be signed off before you can approve the campaign.">
            <select className={fieldClass} value={draft.contentId} onChange={(e) => set('contentId', e.target.value)}>
              <option value="">None</option>
              {usable.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                  {c.live ? '' : c.status === 'retired' ? ' (retired)' : ' (draft)'}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Start (optional)">
              <input type="datetime-local" className={fieldClass} value={draft.startAt} onChange={(e) => set('startAt', e.target.value)} />
            </Field>
            <Field label="End (optional)">
              <input type="datetime-local" className={fieldClass} value={draft.endAt} onChange={(e) => set('endAt', e.target.value)} />
            </Field>
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" className="rounded-xl" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="button"
            className={primaryButtonClass}
            onClick={() => void submit()}
            disabled={saving || !draft.name.trim() || !draft.text.trim() || draft.text.length > TEXT_MAX}
          >
            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
