'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { ClipboardCheck, Loader2, Plus, ShieldCheck, Trash2 } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ConfirmDialog, EmptyState, Panel, StatusBadge, fieldClass, inputClass, primaryButtonClass, tableWrapClass } from '@/components/admin/ui'
import { cn } from '@/lib/utils'
import { wellbeingRefs, type Rule, type ScreeningFormRow, type ScreeningQuestion } from './refs'
import { Counter, Field, LibraryBadge, LoadingRows, RULE_INFO, day, dialogClass, errorText, hintClass, labelClass, parseTags, slugKey } from './shared'

const TEXT_MAX = 300
const LABEL_MAX = 20
const RULES: Rule[] = ['pass', 'restrict', 'refer', 'urgent']

type AnswerDraft = { key: string; label: string; rule: Rule; tags: string }
type QuestionDraft = { key: string; text: string; answers: AnswerDraft[] }
type Draft = { id?: string; name: string; questions: QuestionDraft[] }

const newQuestion = (): QuestionDraft => ({
  key: '',
  text: '',
  answers: [
    { key: 'no', label: 'No', rule: 'pass', tags: '' },
    { key: 'yes', label: 'Yes', rule: 'refer', tags: '' },
  ],
})

const draftFrom = (f: ScreeningFormRow): Draft => ({
  id: f.id,
  name: f.name,
  questions: f.questions.map((q) => ({
    key: q.key,
    text: q.text,
    answers: q.answers.map((a) => ({ key: a.key, label: a.label, rule: a.rule, tags: (a.tags ?? []).join(', ') })),
  })),
})

/** The questions as the server stores them: keys made from the words when left empty, tags only on "restrict". */
function questionsFrom(d: Draft): ScreeningQuestion[] {
  const used = new Set<string>()
  return d.questions.map((q, i) => {
    let key = (q.key.trim().toLowerCase() || slugKey(q.text, 30) || `q${i + 1}`).replace(/[^a-z0-9_]/g, '').slice(0, 30) || `q${i + 1}`
    if (used.has(key)) key = `${key.slice(0, 26)}_${i + 1}`
    used.add(key)
    const answerKeys = new Set<string>()
    return {
      key,
      text: q.text.trim(),
      answers: q.answers.map((a, j) => {
        let k = (a.key.trim().toLowerCase() || slugKey(a.label, 20) || `a${j + 1}`).replace(/[^a-z0-9_]/g, '').slice(0, 20) || `a${j + 1}`
        if (answerKeys.has(k)) k = `${k.slice(0, 16)}_${j + 1}`
        answerKeys.add(k)
        const tags = a.rule === 'restrict' ? parseTags(a.tags) : []
        return { key: k, label: a.label.trim(), rule: a.rule, ...(tags.length ? { tags } : {}) }
      }),
    }
  })
}

/** Screening questions asked before a programme. Signed-off rules decide; Joy never judges answers itself. */
export function ScreeningTab() {
  const forms = useQuery(wellbeingRefs.listScreeningForms, {})
  const [editing, setEditing] = useState<{ draft: Draft; key: number } | null>(null)

  return (
    <div className="space-y-6">
      <Panel title="What each answer can do" description="The most serious answer decides. An unanswered question counts as “See a physio”.">
        <ul className="grid gap-3 p-5 pt-3 sm:grid-cols-2">
          {RULES.map((rule) => (
            <li key={rule} className="flex items-start gap-2 text-sm">
              <StatusBadge tone={RULE_INFO[rule].tone} className="mt-0.5">
                {RULE_INFO[rule].label}
              </StatusBadge>
              <span className="text-neutral-600 dark:text-neutral-300">{RULE_INFO[rule].line}</span>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel
        title="Screening questions"
        description="Each programme links to one set. A set is used only once a clinician signs off its current version."
        actions={
          <Button size="sm" className={primaryButtonClass} onClick={() => setEditing({ draft: { name: '', questions: [newQuestion()] }, key: Date.now() })}>
            <Plus className="mr-1.5 h-4 w-4" />
            New set
          </Button>
        }
      >
        {forms === undefined ? (
          <LoadingRows />
        ) : forms.length === 0 ? (
          <EmptyState
            icon={<ClipboardCheck />}
            title="No screening questions yet"
            description="“Add starter drafts” in the Content library adds a draft set to start from."
          />
        ) : (
          <div className={tableWrapClass}>
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="px-5 py-2">Set</th>
                  <th className="px-3 py-2">Questions</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Signed off by</th>
                </tr>
              </thead>
              <tbody>
                {forms.map((f) => (
                  <tr key={f.id} className="cursor-pointer border-b last:border-0" onClick={() => setEditing({ draft: draftFrom(f), key: Date.now() })}>
                    <td className="px-5 py-2.5">
                      <span className="block font-medium text-rh-ink dark:text-white">{f.name}</span>
                      <span className="block text-xs text-neutral-500">
                        Version {f.version} · changed {day(f.updatedAt)}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 tabular-nums">{f.questions.length}</td>
                    <td className="px-3 py-2.5">
                      <LibraryBadge status={f.status} live={f.live} />
                    </td>
                    <td className="px-3 py-2.5 text-xs text-neutral-600 dark:text-neutral-300">{f.signedOffByName ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {editing && <ScreeningEditor key={editing.key} initial={editing.draft} forms={forms ?? []} onClose={() => setEditing(null)} />}
    </div>
  )
}

function ScreeningEditor({ initial, forms, onClose }: { initial: Draft; forms: ScreeningFormRow[]; onClose: () => void }) {
  const save = useMutation(wellbeingRefs.saveScreeningForm)
  const signOff = useMutation(wellbeingRefs.signOffScreeningForm)
  const [d, setD] = useState<Draft>(initial)
  const [savedJson, setSavedJson] = useState(JSON.stringify(initial))
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState<'sign' | 'withdraw' | null>(null)
  const row = d.id ? forms.find((f) => f.id === d.id) ?? null : null
  const dirty = JSON.stringify(d) !== savedJson

  const setQuestion = (i: number, patch: Partial<QuestionDraft>) =>
    setD((cur) => ({ ...cur, questions: cur.questions.map((q, j) => (j === i ? { ...q, ...patch } : q)) }))
  const setAnswer = (i: number, k: number, patch: Partial<AnswerDraft>) =>
    setD((cur) => ({
      ...cur,
      questions: cur.questions.map((q, j) => (j === i ? { ...q, answers: q.answers.map((a, m) => (m === k ? { ...a, ...patch } : a)) } : q)),
    }))

  const problems = d.questions.map((q) => {
    if (!q.text.trim()) return 'Write the question.'
    if (q.text.length > TEXT_MAX) return `Questions are ${TEXT_MAX} characters at most.`
    if (q.answers.length < 2 || q.answers.length > 3) return 'Give 2 or 3 answers.'
    if (q.answers.some((a) => !a.label.trim())) return 'Each answer needs a label.'
    if (q.answers.some((a) => a.label.trim().length > LABEL_MAX)) return `Answer labels are ${LABEL_MAX} characters at most.`
    if (q.answers.some((a) => a.rule === 'restrict' && parseTags(a.tags).length === 0)) return 'A “Restrict” answer needs the tags it blocks.'
    return null
  })
  const canSave = d.name.trim() && d.questions.length > 0 && d.questions.length <= 20 && problems.every((p) => !p)

  const submit = async () => {
    setSaving(true)
    try {
      const questions = questionsFrom(d)
      const { id } = await save({ ...(d.id ? { id: d.id } : {}), name: d.name, questions })
      const next: Draft = {
        id,
        name: d.name.trim(),
        questions: questions.map((q) => ({ key: q.key, text: q.text, answers: q.answers.map((a) => ({ key: a.key, label: a.label, rule: a.rule, tags: (a.tags ?? []).join(', ') })) })),
      }
      setD(next)
      setSavedJson(JSON.stringify(next))
      toast.success('Saved. It needs signing off before programmes can use it.')
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !saving && !o && onClose()}>
      <DialogContent className={`${dialogClass} sm:max-w-3xl`}>
        <DialogHeader>
          <DialogTitle className="dark:text-white">{d.id ? 'Edit screening questions' : 'New screening questions'}</DialogTitle>
          <DialogDescription>Joy asks these one at a time with tap answers. Any change needs a new clinical sign-off.</DialogDescription>
        </DialogHeader>

        {row && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-rh-canvas p-3 dark:bg-white/[0.04]">
            <div className="text-sm">
              <div className="flex flex-wrap items-center gap-1.5">
                <LibraryBadge status={row.status} live={row.live} />
                <span className="text-xs text-neutral-500">Version {row.version}</span>
              </div>
              <p className="mt-1 text-xs text-neutral-500">
                {row.live && row.signedOffByName ? `Signed off by ${row.signedOffByName}` : 'Not signed off at this version: programmes using it can’t be joined.'}
              </p>
              {dirty && <p className="mt-1 text-xs font-medium text-[#b4690e] dark:text-amber-300">You have unsaved changes. Save first.</p>}
            </div>
            {row.live ? (
              <Button size="sm" variant="outline" className="rounded-xl" disabled={saving || dirty} onClick={() => setConfirm('withdraw')}>
                Withdraw sign-off
              </Button>
            ) : (
              <Button size="sm" className={primaryButtonClass} disabled={saving || dirty || row.status === 'retired'} onClick={() => setConfirm('sign')}>
                <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
                Sign off
              </Button>
            )}
          </div>
        )}

        <div className="space-y-4">
          <Field label="Name" hint="Only admins see this.">
            <Input value={d.name} onChange={(e) => setD((cur) => ({ ...cur, name: e.target.value }))} maxLength={80} placeholder="e.g. Before a movement programme" className={inputClass} />
          </Field>

          {d.questions.map((q, i) => (
            <div key={i} className="space-y-3 rounded-xl border border-black/10 p-3 dark:border-white/10">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-rh-ink dark:text-white">Question {i + 1}</p>
                {d.questions.length > 1 && (
                  <button
                    type="button"
                    title="Remove question"
                    className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-400/10"
                    onClick={() => setD((cur) => ({ ...cur, questions: cur.questions.filter((_, j) => j !== i) }))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
                <div>
                  <label className={cn(labelClass, 'flex items-center justify-between')}>
                    What Joy asks <Counter value={q.text} max={TEXT_MAX} />
                  </label>
                  <Textarea rows={2} value={q.text} onChange={(e) => setQuestion(i, { text: e.target.value })} className={inputClass} placeholder="Has a doctor ever said you have a heart condition?" />
                </div>
                <Field label="Short name" hint="Made from the question if empty">
                  <Input value={q.key} onChange={(e) => setQuestion(i, { key: e.target.value })} maxLength={30} placeholder={slugKey(q.text, 30) || 'heart'} className={inputClass} />
                </Field>
              </div>

              <div className="space-y-2">
                {q.answers.map((a, k) => (
                  <div key={k} className="grid items-start gap-2 sm:grid-cols-[1fr_10rem_1fr_auto]">
                    <div>
                      <Input value={a.label} onChange={(e) => setAnswer(i, k, { label: e.target.value })} maxLength={LABEL_MAX + 5} placeholder="Answer they tap" className={inputClass} />
                      <p className={hintClass}>
                        <Counter value={a.label} max={LABEL_MAX} />
                      </p>
                    </div>
                    <select className={fieldClass} value={a.rule} onChange={(e) => setAnswer(i, k, { rule: e.target.value as Rule })} aria-label="Rule">
                      {RULES.map((r) => (
                        <option key={r} value={r}>
                          {RULE_INFO[r].label}
                        </option>
                      ))}
                    </select>
                    {a.rule === 'restrict' ? (
                      <div>
                        <Input value={a.tags} onChange={(e) => setAnswer(i, k, { tags: e.target.value })} placeholder="Tags it blocks, e.g. knee" className={inputClass} />
                        <p className={hintClass}>Programmes and content with these tags under “Not for”</p>
                      </div>
                    ) : (
                      <p className="pt-2.5 text-xs text-neutral-500">{RULE_INFO[a.rule].line}</p>
                    )}
                    <button
                      type="button"
                      title="Remove answer"
                      disabled={q.answers.length <= 2}
                      className="h-10 rounded-lg px-2 text-rose-600 hover:bg-rose-50 disabled:opacity-30 dark:hover:bg-rose-400/10"
                      onClick={() => setQuestion(i, { answers: q.answers.filter((_, m) => m !== k) })}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
                {q.answers.length < 3 && (
                  <Button size="sm" variant="ghost" className="rounded-xl" onClick={() => setQuestion(i, { answers: [...q.answers, { key: '', label: '', rule: 'pass', tags: '' }] })}>
                    <Plus className="mr-1 h-3.5 w-3.5" />
                    Add answer
                  </Button>
                )}
              </div>
              {problems[i] && <p className="text-xs text-[#be123c]">{problems[i]}</p>}
            </div>
          ))}

          {d.questions.length < 20 && (
            <Button size="sm" variant="outline" className="rounded-xl" onClick={() => setD((cur) => ({ ...cur, questions: [...cur.questions, newQuestion()] }))}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add question
            </Button>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" className="rounded-xl" onClick={onClose} disabled={saving}>
            {dirty ? 'Cancel' : 'Close'}
          </Button>
          <Button type="button" className={primaryButtonClass} onClick={() => void submit()} disabled={saving || !dirty || !canSave}>
            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Save
          </Button>
        </DialogFooter>

        <ConfirmDialog
          open={confirm !== null}
          onOpenChange={(open) => !open && setConfirm(null)}
          title={confirm === 'sign' ? `Sign off “${d.name}”?` : `Withdraw sign-off for “${d.name}”?`}
          description={
            confirm === 'sign'
              ? 'You confirm, as a clinician, that these questions and the rule on each answer are safe for deciding who may start a programme. Your name and the date are recorded.'
              : 'Programmes that use these questions can’t be joined until they’re signed off again.'
          }
          confirmLabel={confirm === 'sign' ? 'Sign off' : 'Withdraw'}
          onConfirm={async () => {
            if (!d.id || !confirm) return
            try {
              await signOff({ id: d.id, signed: confirm === 'sign' })
              toast.success(confirm === 'sign' ? 'Signed off' : 'Sign-off withdrawn')
            } catch (e) {
              toast.error(errorText(e))
              throw e
            }
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
