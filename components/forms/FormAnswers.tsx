'use client'

import { format } from 'date-fns'
import { DrawnSignature, TypedSignature } from '@/components/agreements/SignaturePad'
import { bodyAreaLabels, BodyChart } from './BodyChart'
import type { AnswerValue, FormAnswer, FormSnapshot } from './formTypes'

function answerText(type: string, value: AnswerValue): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (Array.isArray(value)) return type === 'body_map' ? bodyAreaLabels(value).join(', ') || '—' : value.join(', ')
  if (type === 'scale') return `${value} out of 10`
  return String(value)
}

/**
 * A completed form as the clinic keeps it: each question with the answer, the consent wording
 * the patient agreed to, and their signature. Prints cleanly.
 */
export function FormAnswers({
  snapshot,
  answers,
  signatureName,
  signatureDrawing,
  completedAt,
  documentHash,
  redFlags,
}: {
  snapshot: FormSnapshot
  answers: FormAnswer[]
  signatureName: string | null
  signatureDrawing: string | null
  completedAt: number | null
  documentHash?: string | null
  redFlags?: string[]
}) {
  const byId = new Map(answers.map((a) => [a.fieldId, a.value]))
  return (
    <div className="space-y-4 text-sm">
      {redFlags && redFlags.length > 0 && (
        <div className="rounded-xl border border-[#e5484d]/40 bg-[#e5484d]/10 px-3 py-2 text-[#b42318]">
          <p className="font-semibold">Warning signs ticked</p>
          <p>{redFlags.join('; ')}</p>
        </div>
      )}
      {snapshot.fields.length > 0 && (
        <dl className="divide-y divide-black/10">
          {snapshot.fields.map((field) => {
            const value = byId.get(field.id) ?? null
            return (
              <div key={field.id} className="py-2.5">
                <dt className="text-xs opacity-60">{field.label}</dt>
                <dd className="mt-0.5 whitespace-pre-line">{answerText(field.type, value)}</dd>
                {field.type === 'body_map' && Array.isArray(value) && value.length > 0 && <BodyChart value={value} className="mt-2 max-w-xs" />}
              </div>
            )
          })}
        </dl>
      )}
      {snapshot.consentText && (
        <div className="rounded-xl bg-black/[0.03] p-3">
          <p className="mb-1 text-xs font-semibold opacity-60">Agreed to</p>
          <p className="whitespace-pre-line text-xs leading-relaxed opacity-80">{snapshot.consentText}</p>
        </div>
      )}
      {(signatureName || signatureDrawing) && (
        <div>
          <p className="text-xs opacity-60">Signed</p>
          {signatureDrawing ? <DrawnSignature path={signatureDrawing} className="h-16 w-56" /> : signatureName ? <TypedSignature name={signatureName} className="text-3xl" /> : null}
          <p className="text-xs opacity-60">
            {signatureName}
            {completedAt ? ` · ${format(completedAt, "d MMM yyyy 'at' HH:mm")}` : ''}
          </p>
        </div>
      )}
      {!signatureName && completedAt && <p className="text-xs opacity-60">Filled in {format(completedAt, "d MMM yyyy 'at' HH:mm")}</p>}
      {documentHash && <p className="break-all font-mono text-[10px] opacity-40">Fingerprint (SHA-256): {documentHash}</p>}
    </div>
  )
}
