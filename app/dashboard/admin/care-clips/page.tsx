'use client'

import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { AlertTriangle, CheckCircle2, Loader2, RotateCcw, Video, XCircle } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { NewTag } from '@/components/common/NewTag'
import { AdminPage, ConfirmDialog, EmptyState, PageHeader, Panel, StatusBadge, fieldClass, textareaFieldClass } from '@/components/admin/ui'
import { ClipPreview } from '@/components/admin/care/ClipPreview'
import { REJECT_REASONS } from '@/lib/care/clips/qa'
import type { Id } from '@/convex/_generated/dataModel'

type Lint = { level: 'error' | 'warning'; message: string }
type Clip = {
  id: Id<'clips'>
  status: 'needs_generation' | 'generating' | 'ready' | 'failed' | 'approved' | 'rejected' | 'superseded'
  stage: 'voice' | 'render' | 'host' | null
  scriptText: string
  provider: string
  playbackUrl: string | null
  thumbnailUrl: string | null
  durationSec: number | null
  costUsd: number | null
  error: string | null
  speech: { match: number; missed: string[]; extra: string[]; ok: boolean; heard: string } | null
  cues: { s: number; e: number; t: string }[]
  reviewerName: string | null
  approvedAt: number | null
  rejectReason: string | null
  isPlaceholder: boolean
  reused: boolean
  attempts: number
  createdAt: number
}
type NodeRow = {
  nodeId: string
  stage: string
  kind: string
  prompt: string
  script: string
  isIntro: boolean
  lint: Lint[]
  estimate: { seconds: number; usd: number }
  upToDate: boolean
  clip: Clip | null
  history: number
}
type Studio = {
  provider: 'heygen' | 'mock'
  host: 'cloudinary' | 'stream'
  engine: string
  budget: { monthUsd: number; capUsd: number; confirmOverUsd: number; usdPerSecond: number }
  avatar: { personaName: string; provider: string; lookId: string; voiceId: string; provenance: string; disclosureText: string; sourceNotes: string | null; current: boolean; currentLookName: string } | null
  versions: { id: Id<'pathwayVersions'>; label: string; status: string }[]
  checks: readonly { id: string; label: string }[]
  version: { id: Id<'pathwayVersions'>; version: string; status: string; valid: boolean } | null
  nodes: NodeRow[]
  locale?: string
  locales?: readonly { code: string; label: string; native: string }[]
}

// Plain references: the generated api type is at TypeScript's depth limit (TS2589)
const refs = {
  studio: makeFunctionReference<'query', { versionId?: Id<'pathwayVersions'>; locale?: string }, Studio>('careClips:adminClipStudio'),
  saveScript: makeFunctionReference<'mutation', { versionId: Id<'pathwayVersions'>; nodeId: string; script: string }, Lint[]>('careClips:adminSaveScript'),
  registerAvatar: makeFunctionReference<'mutation', Record<string, never>, { created: boolean }>('careClips:adminRegisterJoyAvatar'),
  generate: makeFunctionReference<
    'mutation',
    { versionId: Id<'pathwayVersions'>; nodeIds?: string[]; confirmUsd?: number; locale?: string },
    { queued: number; reused: number; skipped: { nodeId: string; reason: string }[]; estimateUsd: number }
  >('careClips:adminGenerate'),
  approve: makeFunctionReference<'mutation', { clipId: Id<'clips'>; reviewerName: string; checks: string[] }, { ok: true }>('careClips:adminApproveClip'),
  reject: makeFunctionReference<'mutation', { clipId: Id<'clips'>; reason: string }, { ok: true }>('careClips:adminRejectClip'),
  retake: makeFunctionReference<'mutation', { clipId: Id<'clips'> }, { clipId: Id<'clips'>; resumed: boolean }>('careClips:adminRetakeClip'),
}

const errorText = (e: unknown) => {
  const data = (e as { data?: unknown })?.data
  return typeof data === 'string' ? data : 'Something went wrong. Please try again.'
}
const usd = (n: number) => `$${n.toFixed(2)}`
const STAGE_TEXT = { voice: 'Recording Joy’s voice', render: 'HeyGen is lip-syncing', host: 'Preparing the video for phones' } as const

/** What a node needs next, in the order a reviewer works through them. */
function stateOf(n: NodeRow): { label: string; tone: 'neutral' | 'green' | 'amber' | 'red' | 'teal' } {
  const c = n.clip
  if (n.lint.some((l) => l.level === 'error')) return { label: 'Fix the script', tone: 'red' }
  if (!c || !n.upToDate) return { label: c ? 'Script changed: make again' : 'Not made yet', tone: 'neutral' }
  if (c.status === 'generating') return { label: c.stage ? STAGE_TEXT[c.stage] : 'Making…', tone: 'teal' }
  if (c.status === 'ready') return { label: 'Ready to review', tone: 'amber' }
  if (c.status === 'approved') return { label: 'Approved', tone: 'green' }
  if (c.status === 'rejected') return { label: 'Rejected', tone: 'red' }
  if (c.status === 'failed') return { label: 'Failed', tone: 'red' }
  return { label: c.status, tone: 'neutral' }
}

/**
 * Admin › Clip Studio (Rehabify Care, P8): Joy's video for every question of a pathway version.
 * Edit what she says (drafts), make the clips (estimate first), watch each one at phone size with
 * its captions, and approve it with every check ticked or reject it with a reason. A pathway
 * can't be published until all its clips are approved.
 */
export default function ClipStudioPage() {
  const [versionId, setVersionId] = useState<Id<'pathwayVersions'> | undefined>(undefined)
  const [locale, setLocale] = useState('en')
  const studio = useQuery(refs.studio, { ...(versionId ? { versionId } : {}), locale })
  const generate = useMutation(refs.generate)
  const registerAvatar = useMutation(refs.registerAvatar)
  const [confirming, setConfirming] = useState<{ nodeIds?: string[]; usd: number; count: number } | null>(null)

  const missing = useMemo(() => (studio?.nodes ?? []).filter((n) => !n.lint.some((l) => l.level === 'error') && (!n.clip || !n.upToDate || n.clip.status === 'failed')), [studio])
  const missingUsd = studio?.provider === 'mock' ? 0 : missing.reduce((s, n) => s + n.estimate.usd, 0)
  const counts = useMemo(() => {
    const nodes = studio?.nodes ?? []
    return { total: nodes.length, approved: nodes.filter((n) => n.upToDate && n.clip?.status === 'approved').length, review: nodes.filter((n) => n.upToDate && n.clip?.status === 'ready').length }
  }, [studio])

  const run = async (nodeIds: string[] | undefined, confirmUsd?: number) => {
    if (!studio?.version) return
    try {
      const r = await generate({ versionId: studio.version.id, nodeIds, confirmUsd, locale })
      const parts = [r.queued ? `${r.queued} being made` : null, r.reused ? `${r.reused} reused (no cost)` : null, r.skipped.length ? `${r.skipped.length} skipped` : null].filter(Boolean)
      toast.success(parts.join(' · ') || 'Nothing to make: every clip is up to date')
    } catch (e) {
      toast.error(errorText(e))
    }
  }
  const askToRun = (nodeIds: string[] | undefined, usdEstimate: number, count: number) => {
    if (studio?.provider === 'heygen' && usdEstimate > 0) setConfirming({ nodeIds, usd: usdEstimate, count })
    else void run(nodeIds)
  }

  if (studio === undefined) {
    return (
      <AdminPage>
        <Skeleton className="h-64 w-full" />
      </AdminPage>
    )
  }
  const frozen = studio.version?.status === 'published' || studio.version?.status === 'retired'

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Rehabify Care"
        title="Clip Studio"
        description="Joy's video for every question, in each language. Joy is an AI guide played by a real presenter licensed through HeyGen, with a Nigerian voice. Only generic, approved scripts are sent to the video services."
        actions={
          studio.version && missing.length > 0 && studio.avatar ? (
            <Button onClick={() => askToRun(undefined, missingUsd, missing.length)}>
              <Video className="mr-1.5 h-4 w-4" /> Make {missing.length} missing clip{missing.length === 1 ? '' : 's'}
              {studio.provider === 'heygen' ? ` · about ${usd(missingUsd)}` : ''}
            </Button>
          ) : null
        }
      />

      {studio.locales && (
        <div className="mb-4 flex flex-wrap items-center gap-2" role="tablist" aria-label="Language">
          {studio.locales.map((l) => (
            <button
              key={l.code}
              type="button"
              role="tab"
              aria-selected={locale === l.code}
              onClick={() => setLocale(l.code)}
              className={
                locale === l.code
                  ? 'rounded-full bg-neutral-900 px-4 py-1.5 text-sm font-semibold text-white dark:bg-white dark:text-neutral-900'
                  : 'rounded-full bg-neutral-100 px-4 py-1.5 text-sm font-medium text-neutral-600 hover:text-neutral-900 dark:bg-white/[0.06] dark:text-neutral-300'
              }
            >
              {l.native}
            </button>
          ))}
          <NewTag since="2026-12-21T19:00:00Z" />
          {locale !== 'en' && (
            <p className="w-full text-xs text-neutral-500">
              Voiced by YarnGPT (Adaora), lip-synced by HeyGen. Translations are drafts: a native speaker reviews each clip before approving it. Captions follow the audio&apos;s length.
            </p>
          )}
        </div>
      )}

      <div className="mb-4 grid gap-3 lg:grid-cols-3">
        <Panel title="Pathway version">
          <div className="space-y-2 px-5 pb-4">
            <select value={studio.version?.id ?? ''} onChange={(e) => setVersionId(e.target.value as Id<'pathwayVersions'>)} className={fieldClass}>
              {studio.versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label} ({v.status})
                </option>
              ))}
            </select>
            {studio.version && (
              <p className="text-sm text-neutral-600 dark:text-neutral-300">
                {counts.approved} of {counts.total} approved{counts.review ? ` · ${counts.review} waiting for review` : ''}
                {frozen ? ' · published versions are frozen' : ''}
              </p>
            )}
          </div>
        </Panel>
        <Panel title="Joy">
          <div className="space-y-2 px-5 pb-4 text-sm">
            {studio.avatar ? (
              <>
                <p>
                  <span className="font-semibold">{studio.avatar.personaName}</span> · {studio.avatar.provenance === 'ai_generated_fictional' ? 'AI-generated, fictional' : 'real presenter, licensed through HeyGen'}
                </p>
                <p className="text-neutral-600 dark:text-neutral-300">{studio.avatar.sourceNotes}</p>
                {!studio.avatar.current && (
                  <Button size="sm" onClick={() => registerAvatar({}).then(() => toast.success(`Joy is now ${studio.avatar?.currentLookName}`), (e) => toast.error(errorText(e)))}>
                    Switch Joy to {studio.avatar.currentLookName}
                  </Button>
                )}
              </>
            ) : (
              <>
                <p className="text-neutral-600 dark:text-neutral-300">Record where Joy&apos;s face and voice come from before any clip is made.</p>
                <Button size="sm" variant="outline" onClick={() => registerAvatar({}).then(() => toast.success("Joy's avatar recorded"), (e) => toast.error(errorText(e)))}>
                  Record Joy&apos;s avatar
                </Button>
              </>
            )}
          </div>
        </Panel>
        <Panel title="This month">
          <div className="space-y-2 px-5 pb-4 text-sm">
            <p>
              <span className="text-lg font-semibold">{usd(studio.budget.monthUsd)}</span> of {usd(studio.budget.capUsd)} video budget
            </p>
            <div className="h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-white/10">
              <div className="h-full rounded-full bg-rh-lime" style={{ width: `${Math.min(100, (studio.budget.monthUsd / studio.budget.capUsd) * 100)}%` }} />
            </div>
            <p className="text-neutral-600 dark:text-neutral-300">
              {studio.provider === 'heygen'
                ? `Real clips: ElevenLabs voice → HeyGen (${studio.engine}) → ${studio.host === 'cloudinary' ? 'Cloudinary' : 'Cloudflare Stream'}.`
                : 'Stand-in clips (development): nothing is sent out or charged.'}
            </p>
          </div>
        </Panel>
      </div>

      {!studio.version ? (
        <EmptyState icon={<Video />} title="No pathways yet" description="Add a pathway in Care pathways first." />
      ) : !studio.version.valid ? (
        <EmptyState icon={<AlertTriangle />} title="This version doesn't match the pathway format" description="Fix it in Care pathways first." />
      ) : studio.nodes.length === 0 ? (
        <EmptyState icon={<Video />} title="No spoken scripts in this version" description="Questions get a clip when they have a script." />
      ) : (
        <div className="space-y-3">
          {studio.nodes.map((n) => (
            <NodeCard key={n.nodeId} node={n} versionId={studio.version!.id} frozen={frozen} provider={studio.provider} checks={studio.checks} onMake={() => askToRun([n.nodeId], studio.provider === 'heygen' ? n.estimate.usd : 0, 1)} />
          ))}
        </div>
      )}

      <ConfirmDialog
        open={!!confirming}
        onOpenChange={(o) => !o && setConfirming(null)}
        title={`Make ${confirming?.count ?? 0} clip${confirming?.count === 1 ? '' : 's'}?`}
        description={
          confirming
            ? `About ${usd(confirming.usd)} on HeyGen (about ${studio.budget.usdPerSecond.toFixed(3)} a second). This month so far: ${usd(studio.budget.monthUsd)} of ${usd(studio.budget.capUsd)}. Identical clips made before are reused at no cost.`
            : undefined
        }
        confirmLabel="Make them"
        onConfirm={async () => {
          if (confirming) await run(confirming.nodeIds, confirming.usd)
          setConfirming(null)
        }}
      />
    </AdminPage>
  )
}

function NodeCard({ node, versionId, frozen, provider, checks, onMake }: { node: NodeRow; versionId: Id<'pathwayVersions'>; frozen: boolean; provider: string; checks: readonly { id: string; label: string }[]; onMake: () => void }) {
  const saveScript = useMutation(refs.saveScript)
  const approve = useMutation(refs.approve)
  const reject = useMutation(refs.reject)
  const retake = useMutation(refs.retake)
  const [script, setScript] = useState(node.script)
  const [saving, setSaving] = useState(false)
  const [approving, setApproving] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [ticked, setTicked] = useState<string[]>([])
  const [reviewer, setReviewer] = useState('')
  const [reason, setReason] = useState<string>(REJECT_REASONS[0])
  const [reasonNote, setReasonNote] = useState('')
  useEffect(() => setScript(node.script), [node.script])

  const state = stateOf(node)
  const c = node.clip
  const words = script.trim().split(/\s+/).filter(Boolean).length
  const dirty = script.trim() !== node.script.trim()
  const canMake = !node.lint.some((l) => l.level === 'error') && (!c || !node.upToDate || c.status === 'failed') && !dirty

  return (
    <Panel
      title={`${node.nodeId}${node.isIntro ? ' · first clip' : ''}`}
      description={`${node.stage} · ${node.kind.replace(/_/g, ' ')}`}
      actions={<StatusBadge tone={state.tone === 'teal' ? 'teal' : state.tone}>{state.label}</StatusBadge>}
    >
      <div className="grid gap-5 px-5 pb-5 md:grid-cols-[220px_1fr]">
        <div>
          {c?.playbackUrl && node.upToDate ? (
            <ClipPreview playbackUrl={c.playbackUrl} thumbnailUrl={c.thumbnailUrl} cues={c.cues} placeholder={c.isPlaceholder} />
          ) : (
            <div className="mx-auto flex aspect-[9/16] w-full max-w-[220px] flex-col items-center justify-center gap-2 rounded-2xl bg-rh-canvas p-4 text-center text-sm text-neutral-600 dark:bg-white/[0.04] dark:text-neutral-300">
              {c?.status === 'generating' ? <Loader2 className="h-6 w-6 animate-spin" /> : <Video className="h-6 w-6" />}
              {c?.status === 'generating' && c.stage ? STAGE_TEXT[c.stage] : node.upToDate ? 'No video yet' : 'Not made for this script yet'}
            </div>
          )}
        </div>
        <div className="space-y-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">On screen</p>
            <p className="text-sm">{node.prompt}</p>
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-neutral-500" htmlFor={`script-${node.nodeId}`}>
              What Joy says · {words} of 40 words · about {node.estimate.seconds}s
            </label>
            <textarea id={`script-${node.nodeId}`} rows={3} value={script} onChange={(e) => setScript(e.target.value)} disabled={frozen} className={textareaFieldClass} />
            {dirty && !frozen && (
              <div className="mt-2 flex gap-2">
                <Button
                  size="sm"
                  disabled={saving}
                  onClick={async () => {
                    setSaving(true)
                    try {
                      const issues = await saveScript({ versionId, nodeId: node.nodeId, script })
                      toast.success(issues.some((i) => i.level === 'error') ? 'Saved: the script still needs fixing' : 'Script saved: make the clip again')
                    } catch (e) {
                      toast.error(errorText(e))
                    } finally {
                      setSaving(false)
                    }
                  }}
                >
                  Save script
                </Button>
                <Button size="sm" variant="outline" onClick={() => setScript(node.script)}>
                  Undo
                </Button>
              </div>
            )}
          </div>
          {node.lint.length > 0 && (
            <ul className="space-y-1 text-sm">
              {node.lint.map((l, i) => (
                <li key={i} className={`flex items-start gap-1.5 ${l.level === 'error' ? 'text-[#be123c]' : 'text-[#b4690e]'}`}>
                  {l.level === 'error' ? <XCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
                  {l.message}
                </li>
              ))}
            </ul>
          )}

          {c && node.upToDate && (
            <div className="space-y-1.5 rounded-xl bg-rh-canvas p-3 text-sm dark:bg-white/[0.04]">
              {c.speech && (
                <p className={c.speech.ok ? 'text-[#047857]' : 'text-[#be123c]'}>
                  {c.speech.ok ? <CheckCircle2 className="mr-1 inline h-4 w-4" /> : <AlertTriangle className="mr-1 inline h-4 w-4" />}
                  Speech check: {Math.round(c.speech.match * 100)}% of the words heard as written
                  {c.speech.missed.length ? ` · check: ${c.speech.missed.slice(0, 6).join(', ')}` : ''}
                </p>
              )}
              <p className="text-neutral-600 dark:text-neutral-300">
                {c.durationSec ? `${c.durationSec.toFixed(1)}s` : '—'}
                {c.costUsd !== null ? ` · ${usd(c.costUsd)}` : ''}
                {c.reused ? ' · reused from an identical clip' : ''}
                {c.provider === 'mock' ? ' · stand-in' : ''}
              </p>
              {c.status === 'approved' && c.reviewerName && (
                <p className="text-[#047857]">
                  Approved by {c.reviewerName}
                  {c.approvedAt ? ` on ${format(c.approvedAt, 'd MMM yyyy')}` : ''}
                </p>
              )}
              {c.status === 'rejected' && <p className="text-[#be123c]">Rejected: {c.rejectReason}</p>}
              {c.status === 'failed' && <p className="text-[#be123c]">{c.error}</p>}
              {c.status === 'generating' && c.error && <p className="text-[#b4690e]">Trying again: {c.error}</p>}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {canMake && !frozen && (
              <Button size="sm" onClick={onMake}>
                <Video className="mr-1.5 h-4 w-4" />
                {c ? 'Make again' : 'Make clip'}
                {provider === 'heygen' ? ` · about $${node.estimate.usd.toFixed(2)}` : ''}
              </Button>
            )}
            {c && node.upToDate && c.status === 'ready' && !c.isPlaceholder && (
              <>
                <Button size="sm" onClick={() => setApproving(true)}>
                  <CheckCircle2 className="mr-1.5 h-4 w-4" /> Approve
                </Button>
                <Button size="sm" variant="outline" onClick={() => setRejecting(true)}>
                  <XCircle className="mr-1.5 h-4 w-4" /> Reject
                </Button>
              </>
            )}
            {c && node.upToDate && c.status === 'approved' && !frozen && (
              <Button size="sm" variant="outline" onClick={() => setRejecting(true)}>
                Withdraw approval
              </Button>
            )}
            {c && node.upToDate && (c.status === 'failed' || c.status === 'rejected') && !frozen && (
              <Button size="sm" variant="outline" onClick={() => retake({ clipId: c.id }).then((r) => toast.success(r.resumed ? 'Carrying on where it stopped (no new cost)' : 'Making a new take'), (e) => toast.error(errorText(e)))}>
                <RotateCcw className="mr-1.5 h-4 w-4" /> {c.status === 'failed' ? 'Try again' : 'New take'}
              </Button>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={approving}
        onOpenChange={setApproving}
        title={`Approve ${node.nodeId}?`}
        description="Watch it at phone size, with the sound on and then off. Tick each check only if it's true."
        confirmLabel="Approve clip"
        confirmDisabled={!reviewer.trim() || ticked.length < checks.length}
        onConfirm={async () => {
          if (!c) return
          try {
            await approve({ clipId: c.id, reviewerName: reviewer, checks: ticked })
            toast.success('Clip approved')
            setApproving(false)
            setTicked([])
          } catch (e) {
            toast.error(errorText(e))
          }
        }}
      >
        <div className="space-y-3">
          <input value={reviewer} onChange={(e) => setReviewer(e.target.value)} placeholder="Reviewer's full name" className={fieldClass} aria-label="Reviewer's full name" />
          <ul className="max-h-[45vh] space-y-2 overflow-y-auto">
            {checks.map((ch) => (
              <li key={ch.id}>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 accent-rh-lime"
                    checked={ticked.includes(ch.id)}
                    onChange={(e) => setTicked((t) => (e.target.checked ? [...t, ch.id] : t.filter((x) => x !== ch.id)))}
                  />
                  {ch.label}
                </label>
              </li>
            ))}
          </ul>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={rejecting}
        onOpenChange={setRejecting}
        title={c?.status === 'approved' ? `Withdraw approval for ${node.nodeId}?` : `Reject ${node.nodeId}?`}
        description="Say what's wrong, so the next take fixes it. Wrong words or pronunciation: change the script or the pronunciation list first."
        confirmLabel={c?.status === 'approved' ? 'Withdraw' : 'Reject clip'}
        destructive
        onConfirm={async () => {
          if (!c) return
          try {
            await reject({ clipId: c.id, reason: [reason, reasonNote.trim()].filter(Boolean).join(': ') })
            toast.success('Clip rejected')
            setRejecting(false)
            setReasonNote('')
          } catch (e) {
            toast.error(errorText(e))
          }
        }}
      >
        <div className="space-y-2">
          <select value={reason} onChange={(e) => setReason(e.target.value)} className={fieldClass} aria-label="Reason">
            {REJECT_REASONS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          <input value={reasonNote} onChange={(e) => setReasonNote(e.target.value)} placeholder="What exactly (optional)" className={fieldClass} aria-label="What exactly" />
        </div>
      </ConfirmDialog>
    </Panel>
  )
}
