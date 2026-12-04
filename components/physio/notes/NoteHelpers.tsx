'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { ConvexError } from 'convex/values'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { FileText, Plus, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { BodyChart, bodyAreaIds, bodyAreaLabels } from '@/components/forms/BodyChart'
import { cn } from '@/lib/utils'
import { ChipButton } from './bits'
import type { NoteDraft } from './progress'

type Template = { _id: Id<'notesTemplates'>; title: string; content: string; category: string | null; source: 'mine' | 'clinic' | 'rehabify' }

const listRef = makeFunctionReference<'query', Record<string, never>, Template[]>('notesTemplates:listMine')
const saveRef = makeFunctionReference<
  'mutation',
  { templateId?: Id<'notesTemplates'>; title: string; content: string; clinic?: boolean },
  { templateId: Id<'notesTemplates'> }
>('notesTemplates:saveMine')
const deleteRef = makeFunctionReference<'mutation', { templateId: Id<'notesTemplates'> }, { success: boolean }>('notesTemplates:deleteTemplate')

type Section = 'subjective' | 'objective' | 'assessment' | 'treatment' | 'plan'
const MARKERS: Record<string, Section> = { S: 'subjective', O: 'objective', A: 'assessment', T: 'treatment', P: 'plan' }
const LETTER: Record<Section, string> = { subjective: 'S', objective: 'O', assessment: 'A', treatment: 'T', plan: 'P' }

/** "S: …" / "O: …" lines split into the note's sections; text before any marker is Subjective. */
export function templateSections(content: string): Partial<Record<Section, string>> {
  const out: Partial<Record<Section, string[]>> = {}
  let current: Section = 'subjective'
  for (const line of content.replace(/\r\n/g, '\n').split('\n')) {
    const m = line.match(/^\s*([SOATP])\s*:\s?(.*)$/)
    if (m) {
      current = MARKERS[m[1]]
      if (m[2]) (out[current] ??= []).push(m[2])
    } else (out[current] ??= []).push(line)
  }
  return Object.fromEntries(
    Object.entries(out)
      .map(([k, lines]) => [k, (lines ?? []).join('\n').trim()])
      .filter(([, text]) => text)
  ) as Partial<Record<Section, string>>
}

/** The note's text as a template (S: / O: / A: / T: / P: sections). */
function draftAsTemplate(draft: NoteDraft) {
  return (Object.keys(LETTER) as Section[])
    .filter((s) => draft[s].trim())
    .map((s) => `${LETTER[s]}: ${draft[s].trim()}`)
    .join('\n\n')
}

/**
 * "Start from a template": the clinician's own, their clinic's and Rehabify's note templates.
 * A template fills the note's sections (added after anything already written); the note so far
 * can be saved as a template for next time.
 */
export function NoteTemplatePicker({ draft, onApply }: { draft: NoteDraft; onApply: (draft: NoteDraft) => void }) {
  const templates = useQuery(listRef, {})
  const save = useMutation(saveRef)
  const remove = useMutation(deleteRef)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState<null | { title: string; clinic: boolean }>(null)

  const apply = (t: Template) => {
    const parts = templateSections(t.content)
    const next = { ...draft }
    for (const [section, text] of Object.entries(parts) as [Section, string][]) {
      next[section] = next[section].trim() ? `${next[section].trimEnd()}\n${text}` : text
    }
    onApply(next)
    setOpen(false)
    toast.success(`${t.title} added to the note`)
  }

  const saveCurrent = async () => {
    if (!saving) return
    try {
      await save({ title: saving.title, content: draftAsTemplate(draft), clinic: saving.clinic })
      toast.success(saving.clinic ? 'Saved for your clinic' : 'Saved as your template')
      setSaving(null)
    } catch (err) {
      toast.error(err instanceof ConvexError ? String(err.data) : 'Could not save the template.')
    }
  }

  const hasText = Boolean(draftAsTemplate(draft))
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        <ChipButton onClick={() => setOpen((v) => !v)}>
          <FileText className="h-2.5 w-2.5" />
          {open ? 'Hide templates' : 'Start from a template'}
        </ChipButton>
        {hasText && !saving && (
          <ChipButton onClick={() => setSaving({ title: '', clinic: false })}>
            <Plus className="h-2.5 w-2.5" />
            Save as a template
          </ChipButton>
        )}
      </div>
      {saving && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-pt-line p-3">
          <Input value={saving.title} onChange={(e) => setSaving({ ...saving, title: e.target.value })} placeholder="Template name, e.g. Knee OA review" className="h-9 min-w-48 flex-1 text-sm" />
          <label className="flex items-center gap-1.5 text-xs text-pt-muted">
            <input type="checkbox" className="h-3.5 w-3.5 accent-pt-ink" checked={saving.clinic} onChange={(e) => setSaving({ ...saving, clinic: e.target.checked })} />
            Share with my clinic
          </label>
          <Button type="button" size="sm" className="h-9" disabled={!saving.title.trim()} onClick={() => void saveCurrent()}>
            Save
          </Button>
          <Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => setSaving(null)}>
            Cancel
          </Button>
        </div>
      )}
      {open && (
        <div className="rounded-2xl border border-pt-line p-2">
          {templates === undefined ? (
            <p className="px-2 py-1.5 text-sm text-pt-muted">Loading…</p>
          ) : templates.length === 0 ? (
            <p className="px-2 py-1.5 text-sm text-pt-muted">No templates yet. Write a note you use often, then “Save as a template”.</p>
          ) : (
            <ul className="max-h-64 space-y-0.5 overflow-y-auto">
              {templates.map((t) => (
                <li key={t._id} className="flex items-center gap-1">
                  <button type="button" onClick={() => apply(t)} className="min-w-0 flex-1 rounded-xl px-2 py-1.5 text-left hover:bg-pt-hover">
                    <span className="block truncate text-sm text-pt-ink">{t.title}</span>
                    <span className="block truncate text-xs text-pt-muted">
                      {t.source === 'mine' ? 'Yours' : t.source === 'clinic' ? 'Your clinic' : 'Rehabify'} · {t.content.replace(/\s+/g, ' ').slice(0, 80)}
                    </span>
                  </button>
                  {t.source === 'mine' && (
                    <button
                      type="button"
                      aria-label={`Delete ${t.title}`}
                      className="rounded-full p-1.5 text-pt-faint hover:text-pt-ink"
                      onClick={async () => {
                        if (!window.confirm(`Delete the template “${t.title}”?`)) return
                        await remove({ templateId: t._id }).catch(() => toast.error('Could not delete it.'))
                      }}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

const AREAS_PREFIX = 'Pain areas (body chart): '

/**
 * Mark where it hurts on a body chart; the areas are written into the Subjective as one line
 * ("Pain areas (body chart): Lower back, Right knee"), kept in step as areas are tapped.
 */
export function NoteBodyChart({ subjective, onChange }: { subjective: string; onChange: (subjective: string) => void }) {
  const [open, setOpen] = useState(false)
  const line = subjective.split('\n').find((l) => l.startsWith(AREAS_PREFIX))
  const value = line ? bodyAreaIds(line.slice(AREAS_PREFIX.length).split(',').map((s) => s.trim())) : []

  const update = (ids: string[]) => {
    const labels = bodyAreaLabels(ids)
    const others = subjective.split('\n').filter((l) => !l.startsWith(AREAS_PREFIX))
    const text = labels.length ? [`${AREAS_PREFIX}${labels.join(', ')}`, ...others] : others
    onChange(text.join('\n').replace(/^\n+/, ''))
  }

  return (
    <div className="space-y-2">
      <ChipButton onClick={() => setOpen((v) => !v)} className={cn(value.length > 0 && 'border-solid text-pt-ink')}>
        <Plus className="h-2.5 w-2.5" />
        {open ? 'Close body chart' : value.length ? `Body chart (${value.length})` : 'Body chart'}
      </ChipButton>
      {open && <BodyChart value={value} onChange={update} className="max-w-md rounded-2xl border border-pt-line p-3 text-pt-ink" />}
    </div>
  )
}
