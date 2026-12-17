'use client'

import { useEffect, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { AlertTriangle, CheckCircle2, Stethoscope } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { AdminPage, EmptyState, PageHeader, Panel, StatusBadge, fieldClass, textareaFieldClass } from '@/components/admin/ui'
import type { Id } from '@/convex/_generated/dataModel'

type VersionSummary = {
  id: Id<'pathwayVersions'>
  version: string
  status: 'draft' | 'in_review' | 'published' | 'retired'
  checksum: string | null
  signoff: { reviewerName: string; licenceBody: string; licenceNo: string; signedAt: number } | null
  publishedAt: number | null
  createdAt: number
}
type Validation = { draftOk: boolean; publishOk: boolean; errors: string[]; publishErrors: string[]; warnings: string[] }

// Plain references: the generated api type is at TypeScript's depth limit (TS2589)
const refs = {
  list: makeFunctionReference<'query', Record<string, never>, { id: Id<'pathways'>; slug: string; title: string; latestPublishedVersionId: Id<'pathwayVersions'> | null; versions: VersionSummary[] }[]>(
    'carePathways:adminListPathways'
  ),
  get: makeFunctionReference<'query', { versionId: Id<'pathwayVersions'> }, VersionSummary & { definitionJson: string; validation: Validation }>('carePathways:adminGetVersion'),
  seed: makeFunctionReference<'mutation', Record<string, never>, { versionId: Id<'pathwayVersions'>; created: boolean }>('carePathways:adminSeedLowBackDraft'),
  save: makeFunctionReference<'mutation', { versionId: Id<'pathwayVersions'>; definitionJson: string }, Validation>('carePathways:adminSaveDraft'),
  newVersion: makeFunctionReference<'mutation', { fromVersionId: Id<'pathwayVersions'> }, { versionId: Id<'pathwayVersions'>; version: string }>('carePathways:adminNewVersion'),
  publish: makeFunctionReference<
    'mutation',
    { versionId: Id<'pathwayVersions'>; signoff: { reviewerName: string; licenceBody: string; licenceNo: string; signedOn: string; notes?: string } },
    { checksum: string }
  >('carePathways:adminPublish'),
}

const errorText = (e: unknown) => {
  const data = (e as { data?: unknown })?.data
  return typeof data === 'string' ? data : 'Something went wrong. Please try again.'
}
const TONE = { draft: 'amber', in_review: 'amber', published: 'green', retired: 'neutral' } as const

/**
 * Admin › Care pathways (Rehabify Care, P6): the rules-based pathways members go through. Drafts
 * can be edited; publishing needs every check to pass (no TODO_CLINICIAN left) and the reviewing
 * physiotherapist's sign-off, then the version is frozen with its checksum.
 */
export default function CarePathwaysPage() {
  const pathways = useQuery(refs.list, {})
  const seed = useMutation(refs.seed)
  const [selected, setSelected] = useState<Id<'pathwayVersions'> | null>(null)

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Rehabify Care"
        title="Care pathways"
        description="Rules written and signed off by licensed physiotherapists. AI never decides the level of care."
        actions={
          <Button
            variant="outline"
            onClick={() =>
              seed({}).then(
                (r) => {
                  setSelected(r.versionId)
                  toast.success(r.created ? 'Draft low back pain pathway added' : 'The draft is already here')
                },
                (e) => toast.error(errorText(e))
              )
            }
          >
            Add the draft low back pain pathway
          </Button>
        }
      />
      {pathways === undefined ? (
        <Skeleton className="h-40 w-full" />
      ) : pathways.length === 0 ? (
        <EmptyState icon={<Stethoscope />} title="No pathways yet" description="Add the draft low back pain pathway to start." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <Panel title="Versions">
            <ul className="space-y-3 px-5 pb-4">
              {pathways.map((p) => (
                <li key={p.id}>
                  <p className="text-sm font-semibold">{p.title}</p>
                  <ul className="mt-1 space-y-1">
                    {p.versions.map((v) => (
                      <li key={v.id}>
                        <button
                          type="button"
                          onClick={() => setSelected(v.id)}
                          className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-sm ${selected === v.id ? 'bg-rh-canvas dark:bg-white/[0.06]' : 'hover:bg-rh-canvas/60'}`}
                        >
                          <span className="font-mono">{v.version}</span>
                          <StatusBadge tone={TONE[v.status]}>{v.status}</StatusBadge>
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </Panel>
          {selected ? <VersionPanel versionId={selected} onNew={setSelected} /> : <EmptyState title="Choose a version" description="Pick a version on the left." />}
        </div>
      )}
    </AdminPage>
  )
}

function VersionPanel({ versionId, onNew }: { versionId: Id<'pathwayVersions'>; onNew: (id: Id<'pathwayVersions'>) => void }) {
  const v = useQuery(refs.get, { versionId })
  const save = useMutation(refs.save)
  const newVersion = useMutation(refs.newVersion)
  const publish = useMutation(refs.publish)
  const [json, setJson] = useState('')
  const [signoff, setSignoff] = useState({ reviewerName: '', licenceBody: 'MRTB', licenceNo: '', signedOn: format(Date.now(), 'yyyy-MM-dd'), notes: '' })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (v) setJson(v.definitionJson)
  }, [v?.id, v?.definitionJson]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!v) return <Skeleton className="h-96 w-full" />
  const frozen = v.status === 'published' || v.status === 'retired'
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true)
    try {
      await fn()
      toast.success(ok)
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <Panel title={`Version ${v.version}`} description={frozen ? `Frozen. Checksum ${v.checksum?.slice(0, 16)}…` : 'Draft: you can edit it below.'}>
        <div className="space-y-2 px-5 pb-4 text-sm">
          {v.signoff && (
            <p>
              Signed off by {v.signoff.reviewerName} ({v.signoff.licenceBody} {v.signoff.licenceNo}) on {format(v.signoff.signedAt, 'd MMM yyyy')}.
            </p>
          )}
          {v.validation.errors.length > 0 && <Issues title="Problems to fix" items={v.validation.errors} />}
          {v.validation.errors.length === 0 && v.validation.publishErrors.length > 0 && <Issues title="Before it can be published" items={v.validation.publishErrors} />}
          {v.validation.publishOk && !frozen && (
            <p className="flex items-center gap-2 text-[#047857]">
              <CheckCircle2 className="h-4 w-4" /> Passes every check. Ready for sign-off.
            </p>
          )}
          {v.validation.warnings.map((w) => (
            <p key={w} className="text-neutral-500">
              {w}
            </p>
          ))}
          {frozen && (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => act(async () => onNew((await newVersion({ fromVersionId: v.id })).versionId), 'New draft version made')}>
              Make a new version from this one
            </Button>
          )}
        </div>
      </Panel>

      <Panel title="Definition" description="The pathway as JSON. See docs/rehabify-care/06-engine.md for the format.">
        <div className="space-y-3 px-5 pb-4">
          <textarea className={`${textareaFieldClass} font-mono text-xs`} rows={22} value={json} readOnly={frozen} onChange={(e) => setJson(e.target.value)} spellCheck={false} />
          {!frozen && (
            <Button disabled={busy || json === v.definitionJson} onClick={() => act(() => save({ versionId: v.id, definitionJson: json }), 'Draft saved')}>
              Save draft
            </Button>
          )}
        </div>
      </Panel>

      {!frozen && (
        <Panel title="Clinical sign-off and publish" description="Only a licensed physiotherapist who has reviewed every question, rule and message signs off.">
          <div className="grid gap-3 px-5 pb-4 text-sm sm:grid-cols-2">
            {(
              [
                ['reviewerName', 'Reviewing physiotherapist'],
                ['licenceBody', 'Licensing body'],
                ['licenceNo', 'Licence number'],
                ['signedOn', 'Signed on (YYYY-MM-DD)'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="block">
                {label}
                <input className={`${fieldClass} mt-1`} value={signoff[key]} onChange={(e) => setSignoff((s) => ({ ...s, [key]: e.target.value }))} />
              </label>
            ))}
            <label className="block sm:col-span-2">
              Notes
              <textarea className={`${textareaFieldClass} mt-1`} rows={2} value={signoff.notes} onChange={(e) => setSignoff((s) => ({ ...s, notes: e.target.value }))} />
            </label>
            <div className="sm:col-span-2">
              <Button
                disabled={busy || !v.validation.publishOk || !signoff.reviewerName || !signoff.licenceNo}
                className="bg-rh-lime text-rh-ink hover:bg-rh-lime-deep"
                onClick={() => act(() => publish({ versionId: v.id, signoff: { ...signoff, notes: signoff.notes || undefined } }), 'Published and frozen')}
              >
                Publish version {v.version}
              </Button>
            </div>
          </div>
        </Panel>
      )}
    </div>
  )
}

function Issues({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-xl bg-rh-peach p-3 text-[#7a4508]">
      <p className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="h-4 w-4" /> {title}
      </p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  )
}
