'use client'

import { useState } from 'react'
import Image from 'next/image'
import { useParams } from 'next/navigation'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { ConvexError } from 'convex/values'
import { CheckCircle2, Loader2 } from '@/components/icons'
import { RehabifyLoader } from '@/components/brand/RehabifyLoader'
import { DrawPad, TypedSignature } from '@/components/agreements/SignaturePad'
import { BodyChart } from '@/components/forms/BodyChart'
import type { AnswerValue, FormAnswer, FormField, FormSnapshot } from '@/components/forms/formTypes'
import { cn } from '@/lib/utils'

type FormPage = {
  reviewLink: string | null
  status: 'sent' | 'completed' | 'cancelled'
  clinicName: string
  clinicLogoUrl: string | null
  clinicPhone: string | null
  firstName: string | null
  fullName: string | null
  snapshot: FormSnapshot
  completedAt: number | null
}

const getRef = makeFunctionReference<'query', { token: string }, FormPage | null>('clinicForms:getFormByToken')
const submitRef = makeFunctionReference<
  'mutation',
  { token: string; answers: FormAnswer[]; agreed: boolean; signatureName?: string; signatureDrawing?: string; userAgent?: string },
  { ok: boolean }
>('clinicForms:submitFormByToken')

const inputClass =
  'w-full rounded-xl border border-rh-ink/15 bg-white px-3 text-[15px] text-rh-ink outline-none placeholder:text-rh-ink/40 focus:border-rh-ink/40'
const chip = (on: boolean) =>
  cn('rounded-xl border px-3 py-2 text-sm text-left', on ? 'border-rh-ink bg-rh-ink text-white' : 'border-rh-ink/15 bg-white hover:bg-rh-canvas')

/**
 * A clinic form sent to a patient (/f/<token>): no sign-in. They answer, read the consent
 * wording, and sign by typing their name (and drawing, if they like).
 */
export default function PatientFormPage() {
  const { token } = useParams<{ token: string }>()
  const page = useQuery(getRef, { token })
  const submit = useMutation(submitRef)
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({})
  const [agreed, setAgreed] = useState(false)
  const [signatureName, setSignatureName] = useState('')
  const [drawing, setDrawing] = useState('')
  const [draw, setDraw] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  if (page === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-rh-canvas">
        <RehabifyLoader />
      </div>
    )
  }
  if (page === null) {
    return (
      <Shell>
        <h1 className="text-xl font-semibold">This link isn&apos;t working</h1>
        <p className="mt-2 text-rh-ink/70">Ask your physiotherapist or clinic to send the form again.</p>
      </Shell>
    )
  }

  const header = (
    <div className="mb-6 flex items-center gap-3">
      {page.clinicLogoUrl ? (
        <Image src={page.clinicLogoUrl} alt="" width={44} height={44} unoptimized className="h-11 w-11 rounded-xl object-cover" />
      ) : (
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-rh-ink font-semibold text-white">{page.clinicName.charAt(0)}</div>
      )}
      <p className="font-semibold">{page.clinicName}</p>
    </div>
  )

  if (done || page.status === 'completed') {
    // A 9 or 10 on "would you recommend us": the clinic's review link, if it has one
    const recommend = page.snapshot.fields.find((f) => f.purpose === 'recommend')
    const score = recommend ? answers[recommend.id] : null
    const happy = done && typeof score === 'number' && score >= 9 && page.reviewLink
    return (
      <Shell>
        {header}
        <CheckCircle2 className="h-8 w-8" />
        <h1 className="mt-3 text-xl font-semibold">Thank you{page.firstName ? `, ${page.firstName}` : ''}</h1>
        <p className="mt-2 text-rh-ink/70">
          {page.snapshot.title} is with {page.clinicName}. You can close this page.
        </p>
        {happy && (
          <div className="mt-6 rounded-2xl border border-rh-ink/10 bg-white p-5">
            <p className="font-semibold">Glad we could help</p>
            <p className="mt-1 text-sm text-rh-ink/70">Would you share that in a Google review? It helps other people find {page.clinicName}.</p>
            <a
              href={page.reviewLink!}
              target="_blank"
              rel="noreferrer"
              className="mt-4 flex h-11 items-center justify-center rounded-full bg-rh-ink text-sm font-semibold text-white"
            >
              Leave a review
            </a>
          </div>
        )}
      </Shell>
    )
  }
  if (page.status === 'cancelled') {
    return (
      <Shell>
        {header}
        <h1 className="text-xl font-semibold">This form was withdrawn</h1>
        <p className="mt-2 text-rh-ink/70">
          {page.clinicName} no longer needs it{page.clinicPhone ? `. Questions? Call ${page.clinicPhone}.` : '.'}
        </p>
      </Shell>
    )
  }

  const { snapshot } = page
  const set = (id: string, value: AnswerValue) => setAnswers((a) => ({ ...a, [id]: value }))

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await submit({
        token,
        answers: snapshot.fields.map((f) => ({ fieldId: f.id, value: answers[f.id] ?? null })),
        agreed,
        signatureName: signatureName.trim() || undefined,
        signatureDrawing: draw && drawing ? drawing : undefined,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
      })
      setDone(true)
      window.scrollTo({ top: 0 })
    } catch (err) {
      setError(err instanceof ConvexError ? String(err.data) : 'Could not send. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Shell>
      {header}
      <h1 className="text-2xl font-semibold tracking-tight">{snapshot.title}</h1>
      {snapshot.intro && <p className="mt-2 whitespace-pre-line text-rh-ink/70">{snapshot.intro}</p>}
      <form onSubmit={send} className="mt-6 space-y-6">
        {snapshot.fields.map((field) => (
          <Question key={field.id} field={field} value={answers[field.id] ?? null} onChange={(v) => set(field.id, v)} />
        ))}

        {snapshot.consentText && (
          <div className="space-y-3">
            <div className="max-h-80 overflow-y-auto rounded-2xl border border-rh-ink/10 bg-white p-4 text-[15px] leading-relaxed text-rh-ink/80">
              <p className="whitespace-pre-line">{snapshot.consentText}</p>
            </div>
            <label className="flex items-start gap-3 text-[15px]">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 h-5 w-5 accent-rh-ink" />
              <span>I have read this and I agree.</span>
            </label>
          </div>
        )}

        {snapshot.requireSignature && (
          <div className="space-y-3 rounded-2xl border border-rh-ink/10 bg-white p-4">
            <p className="font-medium">Sign</p>
            <input
              value={signatureName}
              onChange={(e) => setSignatureName(e.target.value)}
              placeholder={page.fullName || 'Your full name'}
              autoComplete="name"
              className={cn(inputClass, 'h-11')}
            />
            {signatureName.trim() && !draw && <TypedSignature name={signatureName} className="text-4xl" />}
            {draw ? (
              <DrawPad value={drawing} onChange={setDrawing} />
            ) : (
              <button type="button" onClick={() => setDraw(true)} className="text-sm font-medium underline underline-offset-2">
                Draw your signature instead
              </button>
            )}
            <p className="text-xs text-rh-ink/60">Typing your name here is your signature, with today&apos;s date and time.</p>
          </div>
        )}

        {error && <p className="text-sm text-[#b42318]">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-rh-ink text-[15px] font-semibold text-white disabled:opacity-60"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {snapshot.requireSignature ? 'Sign and send' : 'Send'}
        </button>
        <p className="text-center text-xs text-rh-ink/50">Sent only to {page.clinicName}. Kept securely by Rehabify Health for them.</p>
      </form>
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-rh-canvas text-rh-ink">
      <div className="mx-auto max-w-xl px-4 pb-16 pt-8 sm:pt-12">{children}</div>
    </div>
  )
}

function Question({ field, value, onChange }: { field: FormField; value: AnswerValue; onChange: (v: AnswerValue) => void }) {
  const label = (
    <span className="block text-[15px] font-medium">
      {field.label}
      {!field.required && <span className="font-normal text-rh-ink/50"> (optional)</span>}
    </span>
  )
  const help = field.help ? <span className="block text-sm text-rh-ink/60">{field.help}</span> : null
  switch (field.type) {
    case 'short_text':
      return (
        <label className="block space-y-1.5">
          {label}
          {help}
          <input value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} className={cn(inputClass, 'h-11')} />
        </label>
      )
    case 'long_text':
      return (
        <label className="block space-y-1.5">
          {label}
          {help}
          <textarea value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value)} rows={3} className={cn(inputClass, 'py-2')} />
        </label>
      )
    case 'number':
      return (
        <label className="block space-y-1.5">
          {label}
          {help}
          <input
            inputMode="decimal"
            value={value === null ? '' : String(value)}
            onChange={(e) => onChange(e.target.value.trim() === '' ? null : Number(e.target.value))}
            className={cn(inputClass, 'h-11 max-w-[160px]')}
          />
        </label>
      )
    case 'date':
      return (
        <label className="block space-y-1.5">
          {label}
          {help}
          <input type="date" value={(value as string) ?? ''} onChange={(e) => onChange(e.target.value || null)} className={cn(inputClass, 'h-11 max-w-[200px]')} />
        </label>
      )
    case 'yes_no':
      return (
        <fieldset className="space-y-1.5">
          <legend className="contents">{label}</legend>
          {help}
          <div className="flex gap-2">
            {[true, false].map((option) => (
              <button key={String(option)} type="button" onClick={() => onChange(option)} className={cn(chip(value === option), 'w-24 text-center')}>
                {option ? 'Yes' : 'No'}
              </button>
            ))}
          </div>
        </fieldset>
      )
    case 'scale':
      return (
        <fieldset className="space-y-1.5">
          <legend className="contents">{label}</legend>
          {help}
          <div className="grid grid-cols-11 gap-1">
            {Array.from({ length: 11 }, (_, n) => (
              <button key={n} type="button" onClick={() => onChange(n)} className={cn(chip(value === n), 'px-0 text-center tabular-nums')}>
                {n}
              </button>
            ))}
          </div>
        </fieldset>
      )
    case 'choice':
      return (
        <fieldset className="space-y-1.5">
          <legend className="contents">{label}</legend>
          {help}
          <div className="grid gap-2 sm:grid-cols-2">
            {(field.options ?? []).map((option) => (
              <button key={option} type="button" onClick={() => onChange(option)} className={chip(value === option)}>
                {option}
              </button>
            ))}
          </div>
        </fieldset>
      )
    case 'multi_choice': {
      const picked = Array.isArray(value) ? value : []
      return (
        <fieldset className="space-y-1.5">
          <legend className="contents">{label}</legend>
          {help ?? <span className="block text-sm text-rh-ink/60">Tick all that apply.</span>}
          <div className="grid gap-2 sm:grid-cols-2">
            {(field.options ?? []).map((option) => {
              const on = picked.includes(option)
              const none = option === 'None of these'
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() =>
                    onChange(
                      none
                        ? on
                          ? []
                          : [option]
                        : on
                          ? picked.filter((p) => p !== option)
                          : [...picked.filter((p) => p !== 'None of these'), option]
                    )
                  }
                  className={chip(on)}
                >
                  {option}
                </button>
              )
            })}
          </div>
        </fieldset>
      )
    }
    case 'body_map':
      return (
        <div className="space-y-1.5">
          {label}
          {help}
          <BodyChart value={Array.isArray(value) ? value : []} onChange={(next) => onChange(next)} className="rounded-2xl border border-rh-ink/10 bg-white p-3" />
        </div>
      )
  }
}
