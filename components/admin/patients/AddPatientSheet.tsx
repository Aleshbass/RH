'use client'

/**
 * Admin › All patients › Add patient (owner, 17 Dec 2026): a patient the care team heard from
 * directly. Their record opens next, to pair them with a physio and record what they paid.
 */

import { useState } from 'react'
import { useMutation } from 'convex/react'
import { toast } from 'sonner'
import { Loader2, UserPlus } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { inputClass, primaryButtonClass, softButtonClass } from '@/components/admin/ui'
import { errorMessage } from '@/components/partners/portal/shared'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'
import { NIGERIAN_STATES } from '@/lib/nigerianStates'
import { patientApi, type CareFormat, type CreatePatientResult, type NewPatient } from './patientApi'

const NONE = '__none'

const EMPTY = {
  firstName: '',
  lastName: '',
  phoneNumber: '',
  email: '',
  gender: NONE,
  ageYears: '',
  state: '',
  city: '',
  area: '',
  address: '',
  mainComplaint: '',
  preferredFormat: NONE,
  careTeamNotes: '',
}

type Existing = Extract<CreatePatientResult, { existing: unknown }>['existing']

export function AddPatientSheet({ open, onClose, onOpenPatient }: { open: boolean; onClose: () => void; onOpenPatient: (patientId: string) => void }) {
  const create = useMutation(patientApi.createPatient)
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)
  const [existing, setExisting] = useState<Existing | null>(null)
  const set = (key: keyof typeof EMPTY) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }))
    if (key === 'phoneNumber' || key === 'email') setExisting(null)
  }

  const close = () => {
    onClose()
    window.setTimeout(() => {
      setForm(EMPTY)
      setExisting(null)
    }, 250)
  }

  const submit = async (sharedPhone = false) => {
    if (!form.firstName.trim() || !form.lastName.trim()) return toast.error('Enter their first and last name.')
    if (form.phoneNumber.replace(/\D/g, '').length < 10) return toast.error('Enter their phone number.')
    const age = form.ageYears.trim()
    if (age && !/^\d{1,3}$/.test(age)) return toast.error('Age must be a whole number.')
    const input: NewPatient = {
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      phoneNumber: form.phoneNumber.trim(),
      email: form.email.trim() || undefined,
      gender: form.gender === NONE ? undefined : (form.gender as NewPatient['gender']),
      ageYears: age ? Number(age) : undefined,
      state: form.state.trim() || undefined,
      city: form.city.trim() || undefined,
      area: form.area.trim() || undefined,
      address: form.address.trim() || undefined,
      mainComplaint: form.mainComplaint.trim() || undefined,
      preferredFormat: form.preferredFormat === NONE ? undefined : (form.preferredFormat as CareFormat),
      careTeamNotes: form.careTeamNotes.trim() || undefined,
      sharedPhone: sharedPhone || undefined,
    }
    setSaving(true)
    try {
      const result = await create(input)
      if ('existing' in result) {
        setExisting(result.existing)
        return
      }
      playSound('success')
      toast.success(`${input.firstName} ${input.lastName} added`, {
        description: 'Next: pair them with a physio, then record what they paid.',
      })
      close()
      onOpenPatient(result.created.patientId)
    } catch (error) {
      playSound('error')
      toast.error(errorMessage(error, 'Couldn’t add the patient. Please try again.'))
    } finally {
      setSaving(false)
    }
  }

  const field = 'space-y-1.5'
  const label = 'text-xs font-medium text-neutral-600 dark:text-neutral-300'
  return (
    <Sheet open={open} onOpenChange={(next) => !next && close()}>
      <SheetContent
        side="right"
        className="w-full gap-0 overflow-y-auto border-black/[0.06] bg-rh-canvas p-0 dark:border-white/[0.08] dark:bg-rh-ink sm:max-w-xl"
      >
        <SheetHeader className="border-b border-black/[0.06] p-5 text-left dark:border-white/[0.08]">
          <SheetTitle className="text-xl font-semibold tracking-tight text-rh-ink dark:text-white">Add patient</SheetTitle>
          <SheetDescription className="text-sm text-neutral-500">
            Someone who reached the team directly. Next, their record opens so you can pair them with a physio and record what they paid. Nothing is
            sent to them.
          </SheetDescription>
        </SheetHeader>

        <form
          className="space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className={field}>
              <Label htmlFor="ap-first" className={label}>First name *</Label>
              <Input id="ap-first" autoFocus value={form.firstName} onChange={(e) => set('firstName')(e.target.value)} className={inputClass} />
            </div>
            <div className={field}>
              <Label htmlFor="ap-last" className={label}>Last name *</Label>
              <Input id="ap-last" value={form.lastName} onChange={(e) => set('lastName')(e.target.value)} className={inputClass} />
            </div>
            <div className={field}>
              <Label htmlFor="ap-phone" className={label}>Phone (WhatsApp) *</Label>
              <Input
                id="ap-phone"
                type="tel"
                inputMode="tel"
                placeholder="0803 123 4567"
                value={form.phoneNumber}
                onChange={(e) => set('phoneNumber')(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className={field}>
              <Label htmlFor="ap-email" className={label}>Email <span className="font-normal text-neutral-400">(for their receipt)</span></Label>
              <Input id="ap-email" type="email" value={form.email} onChange={(e) => set('email')(e.target.value)} className={inputClass} />
            </div>
          </div>

          {existing && (
            <div className="space-y-2 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30">
              <p>
                <span className="font-semibold">{existing.name}</span>
                {existing.patientNumber ? ` (${existing.patientNumber})` : ''} is already on Rehabify with this {existing.why === 'email' ? 'email' : 'phone number'}.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  className={cn(primaryButtonClass, 'h-9')}
                  onClick={() => {
                    close()
                    onOpenPatient(existing.patientId)
                  }}
                >
                  Open their record
                </Button>
                {existing.why === 'phone' && (
                  <Button type="button" variant="outline" className={cn(softButtonClass, 'h-9')} disabled={saving} onClick={() => void submit(true)}>
                    Different person, same phone: add anyway
                  </Button>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className={field}>
              <Label className={label}>Gender</Label>
              <Select value={form.gender} onValueChange={set('gender')}>
                <SelectTrigger className={cn(inputClass, 'h-10')} aria-label="Gender">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Not given</SelectItem>
                  <SelectItem value="female">Female</SelectItem>
                  <SelectItem value="male">Male</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                  <SelectItem value="prefer_not_to_say">Prefers not to say</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className={field}>
              <Label htmlFor="ap-age" className={label}>Age</Label>
              <Input id="ap-age" inputMode="numeric" placeholder="e.g. 54" value={form.ageYears} onChange={(e) => set('ageYears')(e.target.value)} className={inputClass} />
            </div>
            <div className={field}>
              <Label htmlFor="ap-state" className={label}>State</Label>
              <Input id="ap-state" list="ap-states" placeholder="e.g. Lagos" value={form.state} onChange={(e) => set('state')(e.target.value)} className={inputClass} />
              <datalist id="ap-states">
                {NIGERIAN_STATES.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
            <div className={field}>
              <Label htmlFor="ap-city" className={label}>City</Label>
              <Input id="ap-city" placeholder="e.g. Lagos" value={form.city} onChange={(e) => set('city')(e.target.value)} className={inputClass} />
            </div>
            <div className={field}>
              <Label htmlFor="ap-area" className={label}>Area / LGA</Label>
              <Input id="ap-area" placeholder="e.g. Lekki" value={form.area} onChange={(e) => set('area')(e.target.value)} className={inputClass} />
            </div>
            <div className={field}>
              <Label className={label}>Video or home visit</Label>
              <Select value={form.preferredFormat} onValueChange={set('preferredFormat')}>
                <SelectTrigger className={cn(inputClass, 'h-10')} aria-label="Video or home visit">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Not given</SelectItem>
                  <SelectItem value="online">Video</SelectItem>
                  <SelectItem value="home_visit">Home visit</SelectItem>
                  <SelectItem value="clinic">Clinic visit</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className={cn(field, 'sm:col-span-2')}>
              <Label htmlFor="ap-address" className={label}>Address (for home visits)</Label>
              <Input id="ap-address" value={form.address} onChange={(e) => set('address')(e.target.value)} className={inputClass} />
            </div>
            <div className={cn(field, 'sm:col-span-2')}>
              <Label htmlFor="ap-complaint" className={label}>Main complaint</Label>
              <Input
                id="ap-complaint"
                placeholder="e.g. Low back pain for 3 months"
                value={form.mainComplaint}
                onChange={(e) => set('mainComplaint')(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className={cn(field, 'sm:col-span-2')}>
              <Label htmlFor="ap-notes" className={label}>Care team notes</Label>
              <Textarea
                id="ap-notes"
                rows={3}
                placeholder="How they reached us, best time to call, anything the physio should know"
                value={form.careTeamNotes}
                onChange={(e) => set('careTeamNotes')(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={close} disabled={saving} className={softButtonClass}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving} className={primaryButtonClass}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserPlus className="mr-2 h-4 w-4" />}
              Add and open their record
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  )
}
