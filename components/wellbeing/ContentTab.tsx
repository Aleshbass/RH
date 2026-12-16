'use client'

import { useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  FileText,
  ImageIcon,
  Loader2,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  UploadCloud,
  Video,
  Volume2,
} from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  ConfirmDialog,
  EmptyState,
  FilterChips,
  Panel,
  fieldClass,
  inputClass,
  primaryButtonClass,
  softButtonClass,
  tableWrapClass,
} from '@/components/admin/ui'
import { cn } from '@/lib/utils'
import { wellbeingRefs, type ContentKind, type ContentRow, type MediaKind } from './refs'
import {
  Counter,
  Field,
  LibraryBadge,
  LoadingRows,
  TOPICS,
  TOPIC_LABEL,
  day,
  dialogClass,
  errorText,
  hintClass,
  labelClass,
  parseTags,
  sectionLabelClass,
  slugKey,
} from './shared'

const BODY_MAX = 1000
const LABEL_MAX = 20
const REPLY_MAX = 600
/** Button names Joy itself uses (convex/wellbeingAdmin.ts saveContent) */
const RESERVED = ['show', 'pause', 'stop', 'resume', 'settings', 'done', 'some', 'skip']

const MB = 1024 * 1024
/** WhatsApp's limits (same as the server's) */
const MEDIA: Record<MediaKind, { types: string[]; max: number; format: string }> = {
  image: { types: ['image/jpeg', 'image/png'], max: 5 * MB, format: 'JPEG or PNG' },
  video: { types: ['video/mp4'], max: 16 * MB, format: 'MP4' },
  audio: { types: ['audio/mpeg', 'audio/ogg', 'audio/mp4', 'audio/aac'], max: 16 * MB, format: 'MP3, OGG, M4A or AAC' },
}

const KIND_LABEL: Record<ContentKind, string> = { text: 'Text', image: 'Picture', video: 'Video', audio: 'Audio' }
const KIND_ICON = { text: FileText, image: ImageIcon, video: Video, audio: Volume2 } as const

type Filter = 'all' | 'live' | 'draft' | 'retired'
type ButtonDraft = { action: string; title: string; reply: string }
type Draft = {
  id?: string
  title: string
  kind: ContentKind
  body: string
  topic: string
  tags: string
  contraindications: string
  buttons: ButtonDraft[]
  mediaKey: string | null
  mediaMime: string | null
}

const draftFrom = (c: ContentRow): Draft => ({
  id: c.id,
  title: c.title,
  kind: c.kind,
  body: c.body,
  topic: c.topic,
  tags: c.tags.join(', '),
  contraindications: c.contraindications.join(', '),
  buttons: c.buttons.map((b) => ({ action: b.action, title: b.title, reply: b.reply ?? '' })),
  mediaKey: c.mediaKey,
  mediaMime: c.mediaMime,
})

const NEW_DRAFT: Draft = { title: '', kind: 'text', body: '', topic: 'movement', tags: '', contraindications: '', buttons: [], mediaKey: null, mediaMime: null }

/** Content library: every health message Joy may send. Nothing goes out until a clinician signs off its current version. */
export function ContentTab() {
  const content = useQuery(wellbeingRefs.listContent, {})
  const addStarters = useMutation(wellbeingRefs.addStarterDrafts)
  const [filter, setFilter] = useState<Filter>('all')
  const [topic, setTopic] = useState('')
  const [editing, setEditing] = useState<{ draft: Draft; key: number } | null>(null)
  const [adding, setAdding] = useState(false)

  const rows = useMemo(
    () =>
      (content ?? []).filter((c) => {
        if (topic && c.topic !== topic) return false
        if (filter === 'live') return c.live
        if (filter === 'draft') return !c.live && c.status !== 'retired'
        if (filter === 'retired') return c.status === 'retired'
        return true
      }),
    [content, filter, topic]
  )

  const counts = {
    all: content?.length ?? 0,
    live: content?.filter((c) => c.live).length ?? 0,
    draft: content?.filter((c) => !c.live && c.status !== 'retired').length ?? 0,
    retired: content?.filter((c) => c.status === 'retired').length ?? 0,
  }

  const seed = async () => {
    setAdding(true)
    try {
      const { added } = await addStarters({})
      toast.success(added ? `${added} starter ${added === 1 ? 'draft' : 'drafts'} added. Each needs a clinician’s sign-off.` : 'Nothing new to add: the starter drafts are already here.')
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setAdding(false)
    }
  }

  return (
    <>
      <Panel
        title="Content library"
        description="Tips, check-ins, alerts and programme days. Joy only sends items marked Live: signed off by a clinician at their current version."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className={softButtonClass} disabled={adding} onClick={() => void seed()}>
              {adding && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Add starter drafts
            </Button>
            <Button size="sm" className={primaryButtonClass} onClick={() => setEditing({ draft: { ...NEW_DRAFT }, key: Date.now() })}>
              <Plus className="mr-1.5 h-4 w-4" />
              New item
            </Button>
          </div>
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <FilterChips
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All', count: counts.all },
              { value: 'live', label: 'Live', count: counts.live },
              { value: 'draft', label: 'Draft', count: counts.draft },
              { value: 'retired', label: 'Retired', count: counts.retired },
            ]}
          />
          <select className={cn(fieldClass, 'h-9 w-auto')} value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="Topic">
            <option value="">All topics</option>
            {TOPICS.map((t) => (
              <option key={t} value={t}>
                {TOPIC_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
        {content === undefined ? (
          <LoadingRows />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<BookOpen />}
            title={content.length === 0 ? 'The library is empty' : 'Nothing matches'}
            description={content.length === 0 ? 'Start with the starter drafts, then edit and sign off each one.' : undefined}
          />
        ) : (
          <div className={tableWrapClass}>
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="px-5 py-2">Item</th>
                  <th className="px-3 py-2">Topic</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Signed off by</th>
                  <th className="px-3 py-2">Changed</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const KindIcon = KIND_ICON[c.kind]
                  return (
                    <tr key={c.id} className="cursor-pointer border-b align-top last:border-0" onClick={() => setEditing({ draft: draftFrom(c), key: Date.now() })}>
                      <td className="px-5 py-2.5">
                        <span className="flex items-center gap-1.5 font-medium text-rh-ink dark:text-white">
                          <KindIcon className="h-3.5 w-3.5 shrink-0 text-neutral-500" />
                          {c.title}
                        </span>
                        <span className="mt-0.5 line-clamp-1 block max-w-md text-xs text-neutral-500">{c.body}</span>
                      </td>
                      <td className="px-3 py-2.5">
                        {TOPIC_LABEL[c.topic] ?? c.topic}
                        {c.tags.length > 0 && <span className="block text-xs text-neutral-500">{c.tags.join(', ')}</span>}
                      </td>
                      <td className="px-3 py-2.5">
                        <LibraryBadge status={c.status} live={c.live} />
                      </td>
                      <td className="px-3 py-2.5 text-xs text-neutral-600 dark:text-neutral-300">
                        {c.signedOffByName ? (
                          <>
                            {c.signedOffByName}
                            {c.signedOffAt && <span className="block text-neutral-500">{day(c.signedOffAt)}</span>}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-neutral-500">
                        {day(c.updatedAt)}
                        <span className="block">Version {c.version}</span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {editing && <ContentEditor key={editing.key} initial={editing.draft} rows={content ?? []} onClose={() => setEditing(null)} />}
    </>
  )
}

function ContentEditor({ initial, rows, onClose }: { initial: Draft; rows: ContentRow[]; onClose: () => void }) {
  const save = useMutation(wellbeingRefs.saveContent)
  const signOff = useMutation(wellbeingRefs.signOffContent)
  const setRetired = useMutation(wellbeingRefs.setContentRetired)
  const sendTest = useMutation(wellbeingRefs.sendTest)
  const uploadUrl = useMutation(wellbeingRefs.mediaUploadUrl)
  const [d, setD] = useState<Draft>(initial)
  const [savedJson, setSavedJson] = useState(JSON.stringify(initial))
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<'sign' | 'withdraw' | 'retire' | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const row = d.id ? rows.find((r) => r.id === d.id) ?? null : null
  const dirty = JSON.stringify(d) !== savedJson
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD((cur) => ({ ...cur, [key]: value }))
  const media = d.kind === 'text' ? null : MEDIA[d.kind]
  const buttonProblems = d.buttons.map((b) => {
    const action = (b.action.trim() || slugKey(b.title, LABEL_MAX)).toLowerCase()
    if (!b.title.trim()) return 'Add a label.'
    if (b.title.trim().length > LABEL_MAX) return `Labels are ${LABEL_MAX} characters at most.`
    if (RESERVED.includes(action)) return 'Joy uses that name itself: change the short name.'
    if (b.reply.length > REPLY_MAX) return `Replies are ${REPLY_MAX} characters at most.`
    return null
  })
  const canSave = d.title.trim() && d.body.trim() && d.body.length <= BODY_MAX && (d.kind === 'text' || d.mediaKey) && buttonProblems.every((p) => !p)

  const upload = async (file: File) => {
    if (d.kind === 'text') return
    const rule = MEDIA[d.kind]
    if (!rule.types.includes(file.type)) {
      toast.error(`Use ${rule.format} for WhatsApp.`)
      return
    }
    if (file.size > rule.max) {
      toast.error(`That file is ${(file.size / MB).toFixed(1)} MB. WhatsApp allows up to ${rule.max / MB} MB.`)
      return
    }
    setBusy('upload')
    try {
      const { key, url } = await uploadUrl({ kind: d.kind, mime: file.type, size: file.size, fileName: file.name })
      const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file })
      if (!res.ok) throw new Error(`Upload failed (${res.status})`)
      setD((cur) => ({ ...cur, mediaKey: key, mediaMime: file.type }))
      toast.success('Uploaded. Save to keep it.')
    } catch (e) {
      toast.error((e as { data?: unknown })?.data ? errorText(e) : 'The upload didn’t work. Check your connection and try again.')
    } finally {
      setBusy(null)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const submit = async () => {
    setBusy('save')
    try {
      const buttons = d.buttons.map((b) => ({
        action: (b.action.trim() || slugKey(b.title, LABEL_MAX)).toLowerCase(),
        title: b.title.trim(),
        ...(b.reply.trim() ? { reply: b.reply.trim() } : {}),
      }))
      const { id } = await save({
        ...(d.id ? { id: d.id } : {}),
        title: d.title,
        kind: d.kind,
        body: d.body,
        topic: d.topic,
        tags: parseTags(d.tags),
        contraindications: parseTags(d.contraindications),
        buttons,
        ...(d.kind !== 'text' && d.mediaKey ? { mediaKey: d.mediaKey } : {}),
        ...(d.kind !== 'text' && d.mediaMime ? { mediaMime: d.mediaMime } : {}),
      })
      const next: Draft = {
        ...d,
        id,
        tags: parseTags(d.tags).join(', '),
        contraindications: parseTags(d.contraindications).join(', '),
        buttons: buttons.map((b) => ({ action: b.action, title: b.title, reply: b.reply ?? '' })),
        mediaKey: d.kind === 'text' ? null : d.mediaKey,
        mediaMime: d.kind === 'text' ? null : d.mediaMime,
      }
      setD(next)
      setSavedJson(JSON.stringify(next))
      toast.success(row?.live ? 'Saved. It’s a draft again until someone signs it off.' : 'Saved')
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  const act = async () => {
    if (!d.id || !confirm) return
    try {
      if (confirm === 'sign' || confirm === 'withdraw') {
        await signOff({ id: d.id, signed: confirm === 'sign' })
        toast.success(confirm === 'sign' ? 'Signed off. It’s Live.' : 'Sign-off withdrawn. Joy stops using it.')
      } else {
        await setRetired({ id: d.id, retired: true })
        toast.success('Retired')
      }
    } catch (e) {
      toast.error(errorText(e))
      throw e
    }
  }

  const restore = async () => {
    if (!d.id) return
    setBusy('restore')
    try {
      await setRetired({ id: d.id, retired: false })
      toast.success('Back as a draft. It needs signing off again.')
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  const test = async () => {
    if (!d.id) return
    setBusy('test')
    try {
      const { queued } = await sendTest({ contentId: d.id })
      toast.success(`Queued for ${queued} test ${queued === 1 ? 'number' : 'numbers'}`)
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  const weatherTopic = d.topic === 'heat' || d.topic === 'weather'

  return (
    <Dialog open onOpenChange={(o) => !busy && !o && onClose()}>
      <DialogContent className={`${dialogClass} sm:max-w-2xl`}>
        <DialogHeader>
          <DialogTitle className="dark:text-white">{d.id ? 'Edit item' : 'New item'}</DialogTitle>
          <DialogDescription>General everyday information only: no diagnosis or exercise prescription. Editing a Live item makes it a draft again until it’s signed off.</DialogDescription>
        </DialogHeader>

        {row && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-rh-canvas p-3 dark:bg-white/[0.04]">
            <div className="min-w-0 text-sm">
              <div className="flex flex-wrap items-center gap-1.5">
                <LibraryBadge status={row.status} live={row.live} />
                <span className="text-xs text-neutral-500">Version {row.version}</span>
              </div>
              <p className="mt-1 text-xs text-neutral-500">
                {row.live && row.signedOffByName
                  ? `Signed off by ${row.signedOffByName}${row.signedOffAt ? ` on ${day(row.signedOffAt)}` : ''}`
                  : row.status === 'retired'
                    ? 'Retired: Joy doesn’t use it.'
                    : 'Not signed off at this version, so Joy doesn’t send it.'}
              </p>
              {dirty && <p className="mt-1 text-xs font-medium text-[#b4690e] dark:text-amber-300">You have unsaved changes. Save first.</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              {row.status === 'retired' ? (
                <Button size="sm" variant="outline" className="rounded-xl" disabled={busy !== null || dirty} onClick={() => void restore()}>
                  <ArchiveRestore className="mr-1.5 h-3.5 w-3.5" />
                  Restore
                </Button>
              ) : (
                <>
                  {row.live ? (
                    <Button size="sm" variant="outline" className="rounded-xl" disabled={busy !== null || dirty} onClick={() => setConfirm('withdraw')}>
                      Withdraw sign-off
                    </Button>
                  ) : (
                    <Button size="sm" className={primaryButtonClass} disabled={busy !== null || dirty} onClick={() => setConfirm('sign')}>
                      <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
                      Sign off
                    </Button>
                  )}
                  <Button size="sm" variant="outline" className={softButtonClass} disabled={busy !== null || dirty} onClick={() => void test()}>
                    {busy === 'test' ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1.5 h-3.5 w-3.5" />}
                    Send test
                  </Button>
                  <Button size="sm" variant="ghost" className="rounded-xl" disabled={busy !== null || dirty} onClick={() => setConfirm('retire')}>
                    <Archive className="mr-1.5 h-3.5 w-3.5" />
                    Retire
                  </Button>
                </>
              )}
            </div>
          </div>
        )}

        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
            <Field label="Title" hint="Only admins see this. Paid messages use it as the topic line.">
              <Input value={d.title} onChange={(e) => set('title', e.target.value)} maxLength={120} className={inputClass} />
            </Field>
            <Field label="Topic">
              <select className={fieldClass} value={d.topic} onChange={(e) => set('topic', e.target.value)}>
                {TOPICS.map((t) => (
                  <option key={t} value={t}>
                    {TOPIC_LABEL[t]}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div>
            <p className={labelClass}>Kind</p>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(KIND_LABEL) as ContentKind[]).map((k) => {
                const KindIcon = KIND_ICON[k]
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setD((cur) => ({ ...cur, kind: k, ...(k !== cur.kind ? { mediaKey: null, mediaMime: null } : {}) }))}
                    className={cn(
                      'flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm transition',
                      d.kind === k ? 'border-rh-ink bg-rh-lime font-semibold text-rh-ink' : 'border-black/10 hover:bg-black/[0.03] dark:border-white/10 dark:hover:bg-white/[0.05]'
                    )}
                  >
                    <KindIcon className="h-3.5 w-3.5" />
                    {KIND_LABEL[k]}
                  </button>
                )
              })}
            </div>
          </div>

          {media && d.kind !== 'text' && (
            <div className="space-y-2 rounded-xl border border-dashed border-black/15 p-3 dark:border-white/15">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  ref={fileRef}
                  type="file"
                  accept={media.types.join(',')}
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) void upload(file)
                  }}
                />
                <Button size="sm" variant="outline" className={softButtonClass} disabled={busy !== null} onClick={() => fileRef.current?.click()}>
                  {busy === 'upload' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <UploadCloud className="mr-1.5 h-4 w-4" />}
                  {d.mediaKey ? 'Replace file' : 'Upload file'}
                </Button>
                <span className="text-xs text-neutral-500">
                  {media.format}, up to {media.max / MB} MB. The message below goes out as its caption.
                </span>
              </div>
              {d.mediaKey && <MediaPreview kind={d.kind} mediaKey={d.mediaKey} />}
            </div>
          )}

          <Field
            label={
              <span className="flex items-center justify-between">
                Message <Counter value={d.body} max={BODY_MAX} />
              </span>
            }
            hint={
              weatherTopic
                ? 'Write {name} and {city}. Weather items can also use {t_max} {t_min} {feels_like} {rain_chance} {rain_mm} {uv} {aqi}.'
                : 'Write {name} for their first name and {city} for their city.'
            }
          >
            <Textarea rows={5} value={d.body} onChange={(e) => set('body', e.target.value)} className={inputClass} />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Suits (tags)"
              hint={
                weatherTopic
                  ? 'Heat with “alert” is the heat alert. Weather with “rain”, “air” or “briefing” is the heavy rain alert, the poor air alert or the daily briefing. Add outdoors, commuting or indoors to fit their work.'
                  : 'Who it’s for, e.g. sitting, manual, outdoors, low, active. Empty suits everyone.'
              }
            >
              <Input value={d.tags} onChange={(e) => set('tags', e.target.value)} placeholder="sitting, posture" className={inputClass} />
            </Field>
            <Field label="Not for (screening tags)" hint="People whose screening answers carry any of these tags never get it.">
              <Input value={d.contraindications} onChange={(e) => set('contraindications', e.target.value)} placeholder="knee, back" className={inputClass} />
            </Field>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className={labelClass}>Buttons under the message (up to 3)</p>
              {d.buttons.length < 3 && (
                <Button size="sm" variant="ghost" className="rounded-xl" onClick={() => set('buttons', [...d.buttons, { action: '', title: '', reply: '' }])}>
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  Add button
                </Button>
              )}
            </div>
            {d.buttons.length === 0 && <p className={hintClass}>Optional. Check-ins use them, e.g. Good, OK, Not great, each with Joy’s reply.</p>}
            {d.buttons.map((b, i) => (
              <div key={i} className="space-y-2 rounded-xl border border-black/10 p-3 dark:border-white/10">
                <div className="grid gap-2 sm:grid-cols-[1fr_10rem_auto]">
                  <div>
                    <Input
                      value={b.title}
                      onChange={(e) => set('buttons', d.buttons.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
                      placeholder="Label they tap"
                      maxLength={LABEL_MAX + 5}
                      className={inputClass}
                    />
                    <p className={hintClass}>
                      <Counter value={b.title} max={LABEL_MAX} />
                    </p>
                  </div>
                  <Input
                    value={b.action}
                    onChange={(e) => set('buttons', d.buttons.map((x, j) => (j === i ? { ...x, action: e.target.value } : x)))}
                    placeholder={slugKey(b.title, LABEL_MAX) || 'short name'}
                    maxLength={LABEL_MAX}
                    className={inputClass}
                    aria-label="Short name"
                  />
                  <button
                    type="button"
                    title="Remove"
                    className="h-10 rounded-lg px-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-400/10"
                    onClick={() => set('buttons', d.buttons.filter((_, j) => j !== i))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <Textarea
                  rows={2}
                  value={b.reply}
                  onChange={(e) => set('buttons', d.buttons.map((x, j) => (j === i ? { ...x, reply: e.target.value } : x)))}
                  placeholder="Joy’s reply when tapped (optional)"
                  className={inputClass}
                />
                {buttonProblems[i] && <p className="text-xs text-[#be123c]">{buttonProblems[i]}</p>}
              </div>
            ))}
            {d.buttons.length > 0 && <p className={hintClass}>The short name is how Joy records the tap. Leave it empty to make one from the label.</p>}
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" className="rounded-xl" onClick={onClose} disabled={busy !== null}>
            {dirty ? 'Cancel' : 'Close'}
          </Button>
          <Button type="button" className={primaryButtonClass} onClick={() => void submit()} disabled={busy !== null || !dirty || !canSave}>
            {busy === 'save' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Save
          </Button>
        </DialogFooter>

        <ConfirmDialog
          open={confirm !== null}
          onOpenChange={(open) => !open && setConfirm(null)}
          title={confirm === 'sign' ? `Sign off “${d.title}”?` : confirm === 'withdraw' ? `Withdraw sign-off for “${d.title}”?` : `Retire “${d.title}”?`}
          description={
            confirm === 'sign'
              ? 'You confirm, as a clinician, that this is safe, general wellbeing information for the people it suits. Your name and the date are recorded. Any edit later takes it off Live until it’s signed off again.'
              : confirm === 'withdraw'
                ? 'Joy stops sending it straight away, including inside programmes that use it.'
                : 'Joy stops using it. You can restore it later as a draft.'
          }
          confirmLabel={confirm === 'sign' ? 'Sign off' : confirm === 'withdraw' ? 'Withdraw' : 'Retire'}
          onConfirm={act}
        />
      </DialogContent>
    </Dialog>
  )
}

/** The uploaded file, through a short-lived private link. */
function MediaPreview({ kind, mediaKey }: { kind: MediaKind; mediaKey: string }) {
  const url = useQuery(wellbeingRefs.mediaPreviewUrl, { key: mediaKey })
  if (url === undefined) return <p className="text-xs text-neutral-500">Loading preview…</p>
  if (url === null) return <p className="text-xs text-neutral-500">Preview isn’t available (file storage isn’t set up here).</p>
  return (
    <div>
      <p className={sectionLabelClass}>Preview</p>
      <div className="mt-1.5">
        {kind === 'image' ? (
          <Image src={url} alt="Uploaded picture" width={480} height={320} unoptimized className="h-auto max-h-64 w-auto max-w-full rounded-xl object-contain" />
        ) : kind === 'video' ? (
          <video src={url} controls preload="metadata" className="max-h-64 w-full rounded-xl bg-black" />
        ) : (
          <audio src={url} controls preload="metadata" className="w-full" />
        )}
      </div>
    </div>
  )
}
