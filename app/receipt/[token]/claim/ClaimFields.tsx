'use client'

import { useEffect, useState } from 'react'

const KEY = 'rh_hmo_claim_details'
const FIELDS = [
  { key: 'hmo', label: 'HMO / insurer', placeholder: 'e.g. the name on your HMO card' },
  { key: 'enrollee', label: 'Enrollee or policy number', placeholder: 'As on your HMO card' },
  { key: 'employer', label: 'Employer or plan (if any)', placeholder: 'Optional' },
  { key: 'reason', label: 'Reason for the visit / diagnosis', placeholder: 'e.g. low back pain (ask your physio if unsure)' },
] as const

/**
 * The patient's own HMO details on the claim statement. Kept only in this browser (so the next
 * claim is quicker), never sent to Rehabify. Printed as plain text.
 */
export function ClaimFields() {
  const [values, setValues] = useState<Record<string, string>>({})
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>
      setValues({ hmo: saved.hmo ?? '', enrollee: saved.enrollee ?? '', employer: saved.employer ?? '' })
    } catch {
      // Nothing saved
    }
  }, [])
  const set = (key: string, value: string) => {
    const next = { ...values, [key]: value }
    setValues(next)
    try {
      // The reason changes per visit, so it isn't remembered
      localStorage.setItem(KEY, JSON.stringify({ hmo: next.hmo, enrollee: next.enrollee, employer: next.employer }))
    } catch {
      // Storage blocked: fine
    }
  }
  return (
    <dl className="grid gap-4 text-sm sm:grid-cols-2">
      {FIELDS.map((f) => (
        <div key={f.key} className={f.key === 'reason' ? 'sm:col-span-2' : undefined}>
          <dt className="text-rh-ink/50">{f.label}</dt>
          <dd className="mt-1">
            <input
              value={values[f.key] ?? ''}
              onChange={(e) => set(f.key, e.target.value)}
              placeholder={f.placeholder}
              maxLength={160}
              className="h-10 w-full rounded-xl border border-rh-ink/15 bg-white px-3 text-sm print:h-auto print:border-0 print:border-b print:border-rh-ink/30 print:rounded-none print:px-0 print:placeholder-transparent"
            />
          </dd>
        </div>
      ))}
    </dl>
  )
}
