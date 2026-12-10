import { Lock } from '@/components/icons'
import { cn } from '@/lib/utils'

/** Set by the server on a clinic's patient the clinic keeps private (convex/helpers/clinicPatientPrivacy.ts). */
export type PrivateToClinic = { view: 'names' | 'ids'; clinics: string[] } | null | undefined

function clinicsText(clinics: string[]) {
  return clinics.length ? clinics.join(' and ') : 'their clinic'
}

/** A small label: this patient's details are the clinic's, so only their ID (or name) shows. */
export function PrivateToClinicBadge({ value, className }: { value: PrivateToClinic; className?: string }) {
  if (!value) return null
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-600 dark:bg-white/10 dark:text-neutral-300',
        className
      )}
      title={`${clinicsText(value.clinics)} keeps this patient's ${value.view === 'ids' ? 'name and contact details' : 'contact details'} private from Rehabify`}
    >
      <Lock className="h-3 w-3 shrink-0" aria-hidden />
      <span className="truncate">Private to {clinicsText(value.clinics)}</span>
    </span>
  )
}

/** The longer explanation, for a patient's record. */
export function PrivateToClinicNote({ value, className }: { value: PrivateToClinic; className?: string }) {
  if (!value) return null
  return (
    <p className={cn('flex items-start gap-2 rounded-xl bg-neutral-100 px-3 py-2 text-xs text-neutral-600 dark:bg-white/10 dark:text-neutral-300', className)}>
      <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>
        A patient of {clinicsText(value.clinics)}, which keeps its patients{' '}
        {value.view === 'ids' ? 'private: Rehabify sees their ID only' : 'contact details private'}. If you need to help with this
        patient, ask the clinic to share them from the patient&rsquo;s record (Share with Rehabify).
      </span>
    </p>
  )
}
