'use client'

import { useEffect, useState } from 'react'
import { useMutation } from 'convex/react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { ChevronDown, ChevronUp, Plus, Trash2 } from '@/components/icons'
import { ChoiceChips } from '@/components/clinic/attendance/shared'
import { Field, FormDrawer, inputClass, selectClass } from '@/components/clinic/formKit'
import { errorText } from '@/components/clinic/hmo/hmoApi'
import { FIELD_TYPE_LABELS, type FieldType, type FormField } from '@/components/forms/formTypes'
import { playSound } from '@/lib/sounds'
import { formsApi, type ClinicForm } from './formsApi'

type Draft = Omit<FormField, 'options'> & { optionsText: string }

const toDraft = (f: FormField): Draft => ({ ...f, optionsText: (f.options ?? []).join('\n') })
const fromDraft = (d: Draft): FormField => {
  const { optionsText, ...rest } = d
  const choices = d.type === 'choice' || d.type === 'multi_choice'
  return { ...rest, options: choices ? optionsText.split('\n').map((o) => o.trim()).filter(Boolean) : undefined }
}

/**
 * Build or change a form: questions of any kind (including a body chart), consent wording and a
 * signature. Forms already sent keep the copy the patient saw.
 */
export function FormEditor({ open, onClose, form }: { open: boolean; onClose: () => void; form: ClinicForm | null }) {
  const save = useMutation(formsApi.saveForm)
  const blank = () => ({
    title: form?.title ?? '',
    kind: (form?.kind ?? 'intake') as ClinicForm['kind'],
    intro: form?.intro ?? '',
    fields: (form?.fields ?? []).map(toDraft),
    consentText: form?.consentText ?? '',
    requireSignature: form?.requireSignature ?? false,
    autoSend: form?.autoSend ?? false,
    active: form?.active ?? true,
  })
  const [state, setState] = useState(blank)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) setState(blank())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, form?._id])

  const setField = (index: number, patch: Partial<Draft>) =>
    setState((s) => ({ ...s, fields: s.fields.map((f, i) => (i === index ? { ...f, ...patch } : f)) }))
  const move = (index: number, by: number) =>
    setState((s) => {
      const fields = [...s.fields]
      const [item] = fields.splice(index, 1)
      fields.splice(Math.max(0, Math.min(fields.length, index + by)), 0, item)
      return { ...s, fields }
    })

  const submit = async () => {
    setBusy(true)
    try {
      await save({
        formId: form?._id,
        title: state.title,
        kind: state.kind,
        intro: state.intro || undefined,
        fields: state.fields.map(fromDraft),
        consentText: state.consentText || undefined,
        requireSignature: state.requireSignature,
        autoSend: state.autoSend,
        active: state.active,
      })
      playSound('success')
      toast.success(form ? 'Form saved' : 'Form added')
      onClose()
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not save the form.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title={form ? `Edit ${form.title}` : 'New form'}
      description="Patients open it from a link, with no sign-in. Forms already sent keep the version the patient saw."
      submitLabel={form ? 'Save form' : 'Add form'}
      onSubmit={submit}
      busy={busy}
      disabled={!state.title.trim()}
      wide
    >
      <Field label="Title">
        <Input value={state.title} onChange={(e) => setState({ ...state, title: e.target.value })} placeholder="e.g. New patient form" className={inputClass} />
      </Field>
      <Field label="Kind">
        <ChoiceChips
          label="Kind"
          value={state.kind}
          options={[
            { value: 'intake', label: 'Intake questions' },
            { value: 'consent', label: 'Consent' },
            { value: 'other', label: 'Other' },
          ]}
          onChange={(kind) => setState({ ...state, kind })}
        />
      </Field>
      <Field label="Note at the top (optional)">
        <Textarea value={state.intro} onChange={(e) => setState({ ...state, intro: e.target.value })} rows={2} />
      </Field>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-xs font-medium text-pt-ink">Questions</p>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8"
            onClick={() =>
              setState((s) => ({
                ...s,
                fields: [...s.fields, { id: `q${Date.now().toString(36)}`, type: 'short_text', label: '', required: false, optionsText: '' }],
              }))
            }
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            Add question
          </Button>
        </div>
        {state.fields.length === 0 && <p className="rounded-xl bg-pt-sunken px-3 py-2 text-xs text-pt-muted">No questions. A consent form can have just its wording and a signature.</p>}
        <ol className="space-y-2">
          {state.fields.map((field, index) => (
            <li key={field.id} className="space-y-2 rounded-2xl border border-pt-line p-3">
              <div className="flex items-start gap-2">
                <span className="mt-2.5 w-5 shrink-0 text-xs text-pt-faint">{index + 1}</span>
                <Input value={field.label} onChange={(e) => setField(index, { label: e.target.value })} placeholder="Question" className={`${inputClass} flex-1`} />
                <div className="flex shrink-0 flex-col">
                  <button type="button" aria-label="Move up" className="text-pt-muted hover:text-pt-ink disabled:opacity-30" disabled={index === 0} onClick={() => move(index, -1)}>
                    <ChevronUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Move down"
                    className="text-pt-muted hover:text-pt-ink disabled:opacity-30"
                    disabled={index === state.fields.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ChevronDown className="h-4 w-4" />
                  </button>
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-9 w-9 shrink-0 text-pt-muted"
                  aria-label="Remove question"
                  onClick={() => setState((s) => ({ ...s, fields: s.fields.filter((_, i) => i !== index) }))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-3 pl-7">
                <select value={field.type} onChange={(e) => setField(index, { type: e.target.value as FieldType })} className={`${selectClass} h-9 w-44`}>
                  {Object.entries(FIELD_TYPE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-1.5 text-xs text-pt-muted">
                  <input type="checkbox" className="h-3.5 w-3.5 accent-pt-ink" checked={field.required} onChange={(e) => setField(index, { required: e.target.checked })} />
                  Must be answered
                </label>
                {field.purpose === 'red_flags' && <span className="text-xs text-pt-muted">Warns the clinician when ticked</span>}
                {field.purpose === 'referral_source' && <span className="text-xs text-pt-muted">Saved as how they heard of you</span>}
                {field.purpose === 'recommend' && <span className="text-xs text-pt-muted">Counts in your recommend score; 9 or 10 offers your review link</span>}
              </div>
              {(field.type === 'choice' || field.type === 'multi_choice') && (
                <div className="pl-7">
                  <Textarea
                    value={field.optionsText}
                    onChange={(e) => setField(index, { optionsText: e.target.value })}
                    rows={3}
                    placeholder={'One choice per line'}
                    className="text-sm"
                  />
                </div>
              )}
            </li>
          ))}
        </ol>
      </div>

      <Field
        label="Consent wording (optional)"
        hint="The patient ticks that they agree. This wording is yours: have it reviewed for your clinic; Rehabify's starting text isn't legal advice."
      >
        <Textarea value={state.consentText} onChange={(e) => setState({ ...state, consentText: e.target.value })} rows={6} />
      </Field>

      <div className="divide-y divide-pt-line rounded-2xl border border-pt-line px-3">
        <label className="flex items-center justify-between gap-3 py-3 text-sm text-pt-ink">
          <span>
            Patient signs it
            <span className="block text-xs text-pt-muted">By typing their name, or drawing.</span>
          </span>
          <Switch checked={state.requireSignature} onCheckedChange={(v) => setState({ ...state, requireSignature: v })} />
        </label>
        <label className="flex items-center justify-between gap-3 py-3 text-sm text-pt-ink">
          <span>
            Send before the first visit
            <span className="block text-xs text-pt-muted">Goes by itself when a new patient&apos;s first visit is booked.</span>
          </span>
          <Switch checked={state.autoSend} onCheckedChange={(v) => setState({ ...state, autoSend: v })} />
        </label>
        {form && (
          <label className="flex items-center justify-between gap-3 py-3 text-sm text-pt-ink">
            <span>In use</span>
            <Switch checked={state.active} onCheckedChange={(v) => setState({ ...state, active: v })} />
          </label>
        )}
      </div>
    </FormDrawer>
  )
}
