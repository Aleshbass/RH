'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAction, useMutation } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { AnimatePresence, motion } from 'framer-motion'
import type { Id } from '@/convex/_generated/dataModel'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/clinic/drawerDialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toast } from 'sonner'
import { ChevronDown, UserPlus, Loader2, FileText } from '@/components/icons'
import { primaryButtonClass } from '@/components/clinic/ui'
import { friendlyError, useClinicianOptions } from './patient-record-shared'
import { playSound } from '@/lib/sounds'
import { NewTag } from '@/components/common/NewTag'
import { cn } from '@/lib/utils'
import { InviteStep } from '@/components/patient-join/InviteStep'
import { StepDots, StepSlide } from '@/components/patient-join/StepDrawerBody'
import { DuplicateHint, formatLocalPhone, useDuplicateCheck } from '@/components/patient-join/useDuplicateCheck'
import { getInviteLink } from '@/components/patient-join/inviteLinkCache'
import { joinRefs } from '@/components/patient-join/refs'
import { RoutePicker, UNPICKED_ROUTE } from '@/components/clinic/referrals/RoutePicker'
import { REFERRAL_ROUTES_SINCE, type PickedRoute, type RouteChoice } from '@/components/clinic/referrals/routesApi'
import { JoyInviteNote } from '@/components/joy/JoyInviteChip'

interface AddPatientModalProps {
  isOpen: boolean
  onClose: () => void
  /** The patient just added (e.g. so a booking form can choose them straight away) */
  onSuccess?: (added: { patientId: string; clinicianId: string; name: string }) => void
}

const EMPTY = {
  firstName: '',
  lastName: '',
  email: '',
  phoneNumber: '',
  dateOfBirth: '',
  gender: 'prefer_not_to_say' as 'male' | 'female' | 'other' | 'prefer_not_to_say',
  address: '',
  city: '',
  medicalHistorySummary: '',
  initialDiagnosis: '',
  assignedClinicianId: '',
}

const field = 'h-10 text-sm bg-pt-surface border-pt-line'

type Mode = 'invite' | 'record'

// Two ways in (owner, 16 Dec 2026): invite now, as before, or keep the record and invite later
const MODES: { value: Mode; label: string; hint: string; newSince?: string }[] = [
  { value: 'invite', label: 'Invite patient', hint: 'They get a WhatsApp invite and join once they accept.' },
  { value: 'record', label: 'Add record only', hint: 'Start notes, assessments and care plans now. Invite them later.', newSince: '2026-12-16T01:08:00Z' },
]

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const addClinicPatientRef = makeFunctionReference<
  'mutation',
  {
    firstName: string
    lastName: string
    email?: string
    phoneNumber?: string
    dateOfBirth?: string
    gender?: 'male' | 'female' | 'other' | 'prefer_not_to_say'
    address?: string
    city?: string
    medicalHistorySummary?: string
    assignedClinicianId?: Id<'users'>
    initialDiagnosis?: string
    recordOnly?: boolean
    referralRoute?: RouteChoice
  },
  { patientId: Id<'users'>; clinicianId: Id<'users'>; existingAccount: boolean; joyInviteAt: number | null; recordOnly?: boolean }
>('clinicTools:addClinicPatient')

/**
 * Add a clinic patient in two quick steps: WhatsApp number (checked against the clinic's patients
 * as it's typed), name and clinician; then their link on WhatsApp or a QR code at reception, with
 * live progress. Everything else is optional, under "More details". From a booking form the
 * patient is handed straight back to the booking instead.
 *
 * "Add record only" keeps the record without inviting them (existing patients during onboarding):
 * nothing is sent until the clinic presses Send invite on their record.
 */
export default function AddPatientModal({ isOpen, onClose, onSuccess }: AddPatientModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [invite, setInvite] = useState<{ patientId: string; name: string } | null>(null)
  const [recorded, setRecorded] = useState<{ patientId: string; name: string; recordOnly: boolean } | null>(null)
  const [mode, setMode] = useState<Mode>('invite')
  const [more, setMore] = useState(false)
  const router = useRouter()
  const [formData, setFormData] = useState(EMPTY)
  const [route, setRoute] = useState<PickedRoute | null>(null)
  const [routeText, setRouteText] = useState('')
  const addPatient = useMutation(addClinicPatientRef)
  const createLink = useAction(joinRefs.createInviteLink)
  const clinicianOptions = useClinicianOptions()
  const duplicate = useDuplicateCheck(formData.phoneNumber)

  // "Add another" keeps the chosen way in (several records in a row during onboarding)
  const reset = () => {
    setFormData(EMPTY)
    setRoute(null)
    setRouteText('')
    setMore(false)
    setInvite(null)
    setRecorded(null)
  }
  const close = () => {
    onClose()
    window.setTimeout(() => {
      reset()
      setMode('invite')
    }, 250)
  }
  const set = (key: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setFormData((d) => ({ ...d, [key]: e.target.value }))

  const goToInvite = (patient: { patientId: string; name: string }) => {
    void getInviteLink(createLink, patient.patientId).catch(() => undefined)
    setInvite(patient)
  }

  const useExisting = () => {
    if (!duplicate) return
    playSound('success')
    if (onSuccess) {
      onClose()
      onSuccess({ patientId: duplicate.patientId, clinicianId: '', name: duplicate.name })
      window.setTimeout(reset, 250)
      return
    }
    if (mode === 'record') {
      close()
      router.push(`/dashboard/clinic/patients/${duplicate.patientId}`)
      return
    }
    goToInvite({ patientId: duplicate.patientId, name: duplicate.name })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    // A record only can come without a number (an old paper record); the invite needs one later
    const digits = formData.phoneNumber.replace(/\D/g, '').length
    if (mode === 'invite' ? digits < 10 : digits > 0 && digits < 10) {
      toast.error(mode === 'invite' ? 'Enter their WhatsApp number. They join and sign in with it.' : 'That phone number looks too short. Check it, or leave it empty.')
      return
    }
    if (!formData.firstName.trim() || !formData.lastName.trim()) {
      toast.error('Enter the first name and last name')
      return
    }
    if (routeText && !route) {
      toast.error(UNPICKED_ROUTE)
      return
    }
    const email = formData.email.trim()
    if (email && !/^\S+@\S+\.\S+$/.test(email)) {
      setMore(true)
      toast.error('That email address doesn’t look right. Check it, or leave it empty.')
      return
    }
    const clinicianId = formData.assignedClinicianId || clinicianOptions.defaultId
    if (!clinicianId) {
      toast.error('Choose the clinician who will treat this patient')
      return
    }

    setIsSubmitting(true)
    try {
      const result = await addPatient({
        firstName: formData.firstName.trim(),
        lastName: formData.lastName.trim(),
        email: email || undefined,
        phoneNumber: formData.phoneNumber.trim() || undefined,
        dateOfBirth: formData.dateOfBirth || undefined,
        gender: formData.gender,
        address: formData.address.trim() || undefined,
        city: formData.city.trim() || undefined,
        medicalHistorySummary: formData.medicalHistorySummary.trim() || undefined,
        initialDiagnosis: formData.initialDiagnosis.trim() || undefined,
        assignedClinicianId: clinicianId as Id<'users'>,
        recordOnly: mode === 'record' || undefined,
        referralRoute: route?.choice,
      })
      const added = {
        patientId: String(result?.patientId ?? ''),
        clinicianId: String(result?.clinicianId ?? clinicianId),
        name: `${formData.firstName.trim()} ${formData.lastName.trim()}`,
      }
      playSound('success')
      if (result?.existingAccount) {
        toast.success('Already on Rehabify', { description: 'Their existing record was linked instead of making a duplicate.' })
      }
      if (!onSuccess && added.patientId) {
        if (mode === 'record') setRecorded({ ...added, recordOnly: Boolean(result?.recordOnly) })
        else goToInvite({ patientId: added.patientId, name: added.name })
        return
      }
      onClose()
      if (added.patientId) onSuccess?.(added)
      window.setTimeout(reset, 250)
    } catch (err: any) {
      // Show the backend's reason (e.g. the email belongs to a staff account)
      toast.error(friendlyError(err, 'Could not add the patient. Please try again.'))
    } finally {
      setIsSubmitting(false)
    }
  }

  const first = (invite ?? recorded)?.name.split(' ')[0] || 'them'

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && close()}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-xl max-h-[90vh] overflow-y-auto bg-pt-surface border-pt-line p-4 sm:p-6 space-y-4">
        <DialogHeader className="space-y-1 text-left">
          <DialogTitle className="text-lg font-semibold tracking-tight text-pt-ink">
            {invite ? `Send ${first} their link` : recorded ? `${first}’s record is ready` : 'Add patient'}
          </DialogTitle>
          <DialogDescription className="text-sm text-pt-muted">
            {invite
              ? `${invite.name} is on your clinic’s list.`
              : recorded
                ? recorded.recordOnly
                  ? 'Nothing has been sent to them.'
                  : `${recorded.name} is on your clinic’s list.`
                : 'Their WhatsApp number, name and clinician. That’s all you need.'}
          </DialogDescription>
        </DialogHeader>

        {!onSuccess && mode === 'invite' && <StepDots step={invite ? 2 : 1} />}

        <StepSlide
          stepKey={invite ? `invite-${invite.patientId}` : recorded ? `record-${recorded.patientId}` : 'details'}
          direction={invite || recorded ? 1 : -1}
        >
          {recorded ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-2xl bg-pt-sunken p-4">
                <FileText className="mt-0.5 h-4 w-4 shrink-0 text-pt-ink" aria-hidden />
                <div className="min-w-0 space-y-1 text-sm">
                  <p className="font-semibold text-pt-ink">
                    {recorded.name} is on your list{recorded.recordOnly ? ' as Record only' : ''}.
                  </p>
                  <p className="text-pt-muted">
                    {recorded.recordOnly
                      ? 'You can write notes, assessments and care plans now. When you’re ready, press Send invite on their record. Joy, their home programme and messages switch on once they accept.'
                      : 'They were already on Rehabify, so their existing record was linked. Nothing was sent.'}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" variant="outline" onClick={reset} className="h-11 text-sm font-medium">
                  <UserPlus className="mr-1.5 h-4 w-4" />
                  Add another
                </Button>
                <Button asChild className={cn('h-11 text-sm font-medium', primaryButtonClass)}>
                  <Link href={`/dashboard/clinic/patients/${recorded.patientId}`} onClick={close}>
                    Open record
                  </Link>
                </Button>
              </div>
            </div>
          ) : invite ? (
            <div className="space-y-3">
              <JoyInviteNote patientId={invite.patientId} firstName={first} />
              <InviteStep
                patientId={invite.patientId}
                firstName={first}
                onDone={close}
                onAddAnother={reset}
              />
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div role="radiogroup" aria-label="How to add them" className="grid grid-cols-2 gap-2">
                {MODES.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    role="radio"
                    aria-checked={mode === m.value}
                    onClick={() => setMode(m.value)}
                    className={cn(
                      'rounded-xl border px-3 py-2.5 text-left transition active:scale-[0.99]',
                      mode === m.value ? 'border-pt-ink bg-pt-sunken' : 'border-pt-line hover:bg-pt-hover'
                    )}
                  >
                    <span className="flex items-center gap-2 text-sm font-semibold text-pt-ink">
                      <span
                        aria-hidden
                        className={cn(
                          'grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full border',
                          mode === m.value ? 'border-pt-ink' : 'border-pt-line'
                        )}
                      >
                        {mode === m.value && <span className="h-1.5 w-1.5 rounded-full bg-pt-ink" />}
                      </span>
                      {m.label}
                      <NewTag since={m.newSince} />
                    </span>
                    <span className="mt-0.5 block text-xs leading-snug text-pt-muted">{m.hint}</span>
                  </button>
                ))}
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-pt-ink">
                  {mode === 'invite' ? (
                    'WhatsApp number *'
                  ) : (
                    <>
                      WhatsApp number <span className="font-normal text-pt-muted">(needed for the invite later)</span>
                    </>
                  )}
                </Label>
                <Input
                  required={mode === 'invite'}
                  autoFocus
                  type="tel"
                  inputMode="tel"
                  placeholder="0803 123 4567"
                  value={formData.phoneNumber}
                  onChange={set('phoneNumber')}
                  onBlur={() => setFormData((d) => ({ ...d, phoneNumber: formatLocalPhone(d.phoneNumber) }))}
                  className={cn(field, 'h-11 text-[15px]')}
                />
                <DuplicateHint
                  duplicate={duplicate}
                  onUse={useExisting}
                  actionLabel={onSuccess ? 'Use this patient' : mode === 'record' ? 'Open their record' : 'Send their link'}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-pt-ink">First name *</Label>
                  <Input required placeholder="e.g. Chinedu" value={formData.firstName} onChange={set('firstName')} className={field} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-pt-ink">Last name *</Label>
                  <Input required placeholder="e.g. Okafor" value={formData.lastName} onChange={set('lastName')} className={field} />
                </div>
              </div>

              {/* Every clinic patient has a treating clinician; the patient stays the clinic's */}
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-pt-ink">
                  Clinician <span className="text-pt-rose-fg">*</span>
                </Label>
                {!clinicianOptions.loading && clinicianOptions.options.length === 0 ? (
                  <p className="rounded-lg bg-pt-amber-bg px-3 py-2 text-xs text-pt-amber-fg">
                    Invite a clinician first: every patient is looked after by someone on your team.{' '}
                    <Link href="/dashboard/clinic/staff" className="font-medium underline">
                      Go to Team
                    </Link>
                  </p>
                ) : (
                  <Select
                    value={formData.assignedClinicianId || clinicianOptions.defaultId || ''}
                    onValueChange={(val) => setFormData((d) => ({ ...d, assignedClinicianId: val }))}
                  >
                    <SelectTrigger className={field}>
                      <SelectValue placeholder="Choose a clinician" />
                    </SelectTrigger>
                    <SelectContent>
                      {/* Active clinicians only: suspended clinicians would be rejected */}
                      {clinicianOptions.options.map((option) => (
                        <SelectItem key={option.id} value={option.id}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>

              {/* Who sent them (clinic feedback, 30 Dec 2026): in view, so it isn't missed */}
              <div className="space-y-1.5">
                <Label className="flex items-center gap-2 text-xs font-medium text-pt-ink">
                  <span>
                    Referral route <span className="font-normal text-pt-muted">(who sent them, optional)</span>
                  </span>
                  <NewTag since={REFERRAL_ROUTES_SINCE} />
                </Label>
                <RoutePicker value={route} onChange={setRoute} onTyping={setRouteText} />
              </div>

              <div className="rounded-2xl border border-pt-line">
                <button
                  type="button"
                  onClick={() => setMore((open) => !open)}
                  aria-expanded={more}
                  className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold text-pt-ink"
                >
                  <span>
                    More details <span className="font-normal text-pt-muted">(optional)</span>
                  </span>
                  <ChevronDown className={cn('h-4 w-4 text-pt-faint transition-transform duration-200', more && 'rotate-180')} />
                </button>
                <AnimatePresence initial={false}>
                  {more && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="space-y-3 px-4 pb-4">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-medium text-pt-ink">
                            Email <span className="font-normal text-pt-muted">(if they have one)</span>
                          </Label>
                          <Input type="email" placeholder="patient@example.com" value={formData.email} onChange={set('email')} className={field} />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <Label className="text-xs font-medium text-pt-ink">Date of birth</Label>
                            <Input type="date" value={formData.dateOfBirth} onChange={set('dateOfBirth')} className={field} />
                          </div>
                          <div className="space-y-1.5">
                            <Label className="text-xs font-medium text-pt-ink">Gender</Label>
                            <Select value={formData.gender} onValueChange={(val: any) => setFormData((d) => ({ ...d, gender: val }))}>
                              <SelectTrigger className={field}>
                                <SelectValue placeholder="Select gender" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="male">Male</SelectItem>
                                <SelectItem value="female">Female</SelectItem>
                                <SelectItem value="other">Other</SelectItem>
                                <SelectItem value="prefer_not_to_say">Prefer not to say</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs font-medium text-pt-ink">Main complaint</Label>
                          <Input placeholder="e.g. Low back pain going down the left leg" value={formData.initialDiagnosis} onChange={set('initialDiagnosis')} className={field} />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs font-medium text-pt-ink">Medical history</Label>
                          <Textarea
                            placeholder="Past surgeries, other conditions (e.g. diabetes, hypertension), allergies, medicines"
                            value={formData.medicalHistorySummary}
                            onChange={set('medicalHistorySummary')}
                            rows={3}
                            className="text-sm bg-pt-surface border-pt-line"
                          />
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
                <Button type="button" variant="outline" onClick={close} disabled={isSubmitting} className="h-10 text-sm font-medium">
                  Cancel
                </Button>
                <Button type="submit" disabled={isSubmitting} className={cn('h-10 px-4 text-sm font-medium sm:min-w-[170px]', primaryButtonClass)}>
                  {isSubmitting ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <UserPlus className="mr-1.5 h-4 w-4" />}
                  {mode === 'record' ? 'Add record' : onSuccess ? 'Add patient' : 'Add and continue'}
                </Button>
              </div>
            </form>
          )}
        </StepSlide>
      </DialogContent>
    </Dialog>
  )
}
