'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FileText, Loader2, Plus } from '@/components/icons'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { Field, FormDrawer, inputClass, rowClass } from '@/components/clinic/formKit'
import { EmptyState, Panel, StatusBadge } from '@/components/clinic/ui'
import { errorText } from '@/components/clinic/hmo/hmoApi'
import { playSound } from '@/lib/sounds'
import { lettersApi, type LetterTemplate } from './LettersPanel'

const PLACEHOLDERS = [
  'patient_name',
  'patient_first_name',
  'date_of_birth',
  'condition',
  'first_visit',
  'last_visit',
  'visits_count',
  'hmo',
  'enrollee_id',
  'clinic_name',
  'clinic_phone',
  'clinic_address',
  'date',
]

/** Forms › Letter templates: the clinic's sick notes and letters, filled from a patient's record. */
export function LetterTemplatesPanel() {
  const { requireFullAccess } = useClinicAccess()
  const templates = useQuery(lettersApi.listTemplates, {})
  const save = useMutation(lettersApi.saveTemplate)
  const addStarters = useMutation(lettersApi.addStarterTemplates)
  const [editing, setEditing] = useState<LetterTemplate | 'new' | null>(null)
  const [form, setForm] = useState({ title: '', body: '', active: true })
  const [busy, setBusy] = useState(false)

  if (!templates) return null

  const open = (t: LetterTemplate | 'new') =>
    requireFullAccess('Letter templates', () => {
      setForm(t === 'new' ? { title: '', body: '', active: true } : { title: t.title, body: t.body, active: t.active })
      setEditing(t)
    })

  const submit = async () => {
    setBusy(true)
    try {
      await save({ templateId: editing && editing !== 'new' ? editing._id : undefined, title: form.title, body: form.body, active: form.active })
      playSound('success')
      toast.success('Template saved')
      setEditing(null)
    } catch (err) {
      toast.error(errorText(err, 'Could not save the template.'))
    } finally {
      setBusy(false)
    }
  }

  const ready = async () => {
    if (!requireFullAccess('Letter templates')) return
    setBusy(true)
    try {
      const { added } = await addStarters({})
      playSound('success')
      toast.success(added ? `${added} letter template${added === 1 ? '' : 's'} added` : 'You have them all already')
    } catch (err) {
      toast.error(errorText(err, 'Could not add them.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Panel
        title="Letter templates"
        description="Write letters from a patient's record (Letters tab): their details fill in by themselves."
        actions={
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => void ready()} disabled={busy}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Add ready-made
            </Button>
            <Button size="sm" variant="outline" onClick={() => open('new')}>
              <Plus className="mr-1.5 h-4 w-4" />
              New
            </Button>
          </div>
        }
      >
        {templates.length === 0 ? (
          <EmptyState icon={<FileText className="h-8 w-8" />} title="No letter templates" description="Add the ready-made sick note, referral letter, attendance letter and HMO report." />
        ) : (
          <ul className="divide-y divide-pt-line">
            {templates.map((t) => (
              <li key={t._id}>
                <button type="button" onClick={() => open(t)} className={`${rowClass} w-full text-left hover:bg-pt-hover`}>
                  <p className="min-w-0 flex-1 truncate text-sm font-medium text-pt-ink">{t.title}</p>
                  {!t.active && <StatusBadge>Not in use</StatusBadge>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <FormDrawer
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'New letter template' : 'Edit letter template'}
        submitLabel="Save"
        onSubmit={submit}
        busy={busy}
        disabled={!form.title.trim() || !form.body.trim()}
        wide
      >
        <Field label="Title">
          <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Letter" hint={`Fills in by itself: ${PLACEHOLDERS.map((p) => `{{${p}}}`).join(' ')}`}>
          <Textarea value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} rows={14} className="font-serif text-sm" />
        </Field>
        {editing !== 'new' && (
          <label className="flex items-center gap-2 text-sm text-pt-ink">
            <input type="checkbox" className="h-4 w-4 accent-pt-ink" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
            In use
          </label>
        )}
      </FormDrawer>
    </>
  )
}
