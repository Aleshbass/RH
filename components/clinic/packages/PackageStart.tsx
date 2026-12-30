'use client'

/**
 * "Sessions already used": a package bought before today starts where it really is (3 of 10). The
 * clinic ticks the past visits it paid for, and adds any that aren't on Rehabify. Shared by
 * adding a package and correcting one.
 */

import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Field, FormDrawer, inputClass } from '@/components/clinic/formKit'
import { errorText } from '@/components/clinic/hmo/hmoApi'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'
import { packagesApi, type PatientPackage, type UncountedVisit } from './packagesApi'
import { SessionBar } from './SessionBar'

export type PackageStart = { usedBefore: number; visitIds: Id<'appointments'>[] }

/** A whole number from 0, or null when what's typed isn't one. */
export function wholeNumber(text: string): number | null {
  const value = text.trim()
  if (!value) return 0
  return /^\d{1,3}$/.test(value) ? Number(value) : null
}

export function PackageStartFields({
  visits,
  picked,
  onPicked,
  before,
  onBefore,
  total,
  alreadyCounted = 0,
}: {
  visits: UncountedVisit[] | undefined
  picked: ReadonlySet<string>
  onPicked: (next: Set<string>) => void
  before: string
  onBefore: (value: string) => void
  total: number
  /** Visits this package has counted already (correcting one) */
  alreadyCounted?: number
}) {
  const beforeCount = wholeNumber(before)
  const used = (beforeCount ?? 0) + picked.size + alreadyCounted
  const tooMany = total > 0 && used > total
  return (
    <div className="space-y-4">
      {visits === undefined ? (
        <Skeleton className="h-20 rounded-xl bg-pt-sunken" />
      ) : visits.length > 0 ? (
        <fieldset>
          <legend className="text-xs font-medium text-pt-ink">Past visits this package paid for</legend>
          <ul className="mt-1.5 max-h-60 divide-y divide-pt-line overflow-y-auto rounded-xl border border-pt-line">
            {visits.map((visit) => (
              <li key={visit.appointmentId}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-pt-hover">
                  <input
                    type="checkbox"
                    className="h-4 w-4 shrink-0 accent-pt-ink"
                    checked={picked.has(visit.appointmentId)}
                    onChange={(e) => {
                      const next = new Set(picked)
                      if (e.target.checked) next.add(visit.appointmentId)
                      else next.delete(visit.appointmentId)
                      onPicked(next)
                    }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-pt-ink">{format(visit.at, 'EEE d MMM yyyy')}</span>
                    <span className="block truncate text-xs text-pt-muted">{[visit.service, visit.clinician].filter(Boolean).join(' · ')}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : null}
      <Field
        label={visits?.length || alreadyCounted ? 'Other sessions used, not on Rehabify' : 'Sessions already used'}
        hint={beforeCount === null ? undefined : 'Sessions they had that have no visit here.'}
      >
        <Input inputMode="numeric" value={before} onChange={(e) => onBefore(e.target.value)} placeholder="0" className={inputClass} aria-invalid={beforeCount === null || tooMany} />
      </Field>
      {beforeCount === null && <p className="text-xs text-pt-rose-fg">Enter a whole number, like 3.</p>}
      {total > 0 && beforeCount !== null && (
        <div className={cn('rounded-xl p-3 text-sm', tooMany ? 'bg-pt-rose-bg text-pt-rose-fg' : 'bg-pt-sunken text-pt-ink')} aria-live="polite">
          {tooMany ? (
            `That’s ${used} sessions, but the package has ${total}.`
          ) : (
            <>
              <p className="font-semibold tabular-nums">
                {used} of {total} completed, {total - used} remaining
              </p>
              <SessionBar used={used} total={total} className="mt-2" />
            </>
          )}
        </div>
      )}
    </div>
  )
}

/** Corrects how many sessions of a package are used. */
export function CorrectPackageDrawer({
  pkg,
  patientId,
  onClose,
}: {
  pkg: (PatientPackage & { uses: unknown[] }) | null
  patientId: Id<'users'>
  onClose: () => void
}) {
  const correct = useMutation(packagesApi.correctPackageUse)
  const visits = useQuery(packagesApi.getUncountedVisits, pkg ? { patientId } : 'skip')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [before, setBefore] = useState('')
  const [busy, setBusy] = useState(false)
  // Kept while the drawer slides closed
  const [shown, setShown] = useState(pkg)
  useEffect(() => {
    if (!pkg) return
    setShown(pkg)
    setPicked(new Set())
    setBefore(pkg.usedBefore ? String(pkg.usedBefore) : '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pkg?._id])
  const counted = shown?.uses.length ?? 0
  const beforeCount = wholeNumber(before)
  const used = useMemo(() => (beforeCount ?? 0) + picked.size + counted, [beforeCount, picked, counted])

  const submit = async () => {
    if (!pkg || beforeCount === null) return
    setBusy(true)
    try {
      const result = await correct({ patientPackageId: pkg._id, start: { usedBefore: beforeCount, visitIds: [...picked] as Id<'appointments'>[] } })
      playSound('success')
      toast.success(`${result.sessionsUsed} of ${pkg.sessionsTotal} completed, ${result.sessionsLeft} remaining`)
      onClose()
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not change the package.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDrawer
      open={pkg !== null}
      onClose={onClose}
      title="Correct sessions used"
      description={shown?.name}
      submitLabel="Save"
      onSubmit={submit}
      busy={busy}
      disabled={beforeCount === null || used > (shown?.sessionsTotal ?? 0)}
    >
      {counted > 0 && (
        <p className="text-sm text-pt-muted">
          {counted} visit{counted === 1 ? ' is' : 's are'} counted already. To take one off, use Give back beside it.
        </p>
      )}
      <PackageStartFields
        visits={visits}
        picked={picked}
        onPicked={setPicked}
        before={before}
        onBefore={setBefore}
        total={shown?.sessionsTotal ?? 0}
        alreadyCounted={counted}
      />
    </FormDrawer>
  )
}
