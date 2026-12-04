'use client'

import { useEffect, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { Loader2 } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Panel, primaryButtonClass } from '@/components/clinic/ui'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { errorText, numberOrUndefined } from '@/components/clinic/hmo/hmoApi'
import { playSound } from '@/lib/sounds'
import { policiesApi } from './policiesApi'

/**
 * Clinic settings › Missed visits: late cancellations and no-shows (a fee, or a package session),
 * and a deposit offered when booking.
 */
export function VisitPolicyPanel() {
  const { requireFullAccess } = useClinicAccess()
  const policy = useQuery(policiesApi.getPolicy, {})
  const save = useMutation(policiesApi.savePolicy)
  const [form, setForm] = useState<{
    hours: string
    lateFee: string
    noShowFee: string
    deposit: string
    autoCharge: boolean
    usesPackage: boolean
    sms: boolean
  } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!policy || form) return
    setForm({
      hours: String(policy.lateCancelHours),
      lateFee: policy.lateCancelFeeNaira ? String(policy.lateCancelFeeNaira) : '',
      noShowFee: policy.noShowFeeNaira ? String(policy.noShowFeeNaira) : '',
      deposit: policy.depositNaira ? String(policy.depositNaira) : '',
      autoCharge: policy.autoCharge,
      usesPackage: policy.missedUsesPackage,
      sms: policy.smsReminders,
    })
  }, [policy, form])
  if (!policy || !form) return null

  const submit = async () => {
    if (!requireFullAccess('Missed visits')) return
    setBusy(true)
    try {
      await save({
        lateCancelHours: Math.round(numberOrUndefined(form.hours) ?? 24),
        lateCancelFeeNaira: numberOrUndefined(form.lateFee),
        noShowFeeNaira: numberOrUndefined(form.noShowFee),
        depositNaira: numberOrUndefined(form.deposit),
        autoCharge: form.autoCharge,
        missedUsesPackage: form.usesPackage,
        smsReminders: form.sms,
      })
      playSound('success')
      toast.success('Saved')
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not save.'))
    } finally {
      setBusy(false)
    }
  }

  const naira = (key: 'lateFee' | 'noShowFee' | 'deposit', label: string, hint: string) => (
    <label className="space-y-1.5">
      <span className="block text-xs font-medium text-pt-ink">{label}</span>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-pt-muted">₦</span>
        <Input inputMode="decimal" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} placeholder="None" className="h-10 pl-7 text-sm" />
      </div>
      <span className="block text-xs text-pt-muted">{hint}</span>
    </label>
  )

  return (
    <Panel title="Missed visits" description="What happens when a patient cancels late or doesn't come, and an optional deposit when booking.">
      <div id="missed-visits" className="scroll-mt-20 space-y-4 p-4 sm:p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5">
            <span className="block text-xs font-medium text-pt-ink">Late if cancelled within (hours)</span>
            <Input inputMode="numeric" value={form.hours} onChange={(e) => setForm({ ...form, hours: e.target.value })} className="h-10 text-sm" />
            <span className="block text-xs text-pt-muted">Before the visit. 0 means no late cancellations.</span>
          </label>
          {naira('lateFee', 'Late cancellation fee', 'Asked when a patient cancels late.')}
          {naira('noShowFee', 'No-show fee', 'Asked when a visit is marked as a no-show.')}
          {!policy.solo && naira('deposit', 'Deposit when booking', 'Offered in Book appointment, to hold the time.')}
        </div>
        <div className="divide-y divide-pt-line rounded-2xl border border-pt-line px-3">
          <label className="flex items-center justify-between gap-3 py-3 text-sm text-pt-ink">
            <span>
              Ask for fees by themselves
              <span className="block text-xs text-pt-muted">Off: you charge them by hand from the visit (Charge fee), so you can let it go for a good reason.</span>
            </span>
            <Switch checked={form.autoCharge} onCheckedChange={(v) => setForm({ ...form, autoCharge: v })} />
          </label>
          <label className="flex items-center justify-between gap-3 py-3 text-sm text-pt-ink">
            <span>
              Use a package session instead
              <span className="block text-xs text-pt-muted">Patients with a package lose a session rather than paying a fee.</span>
            </span>
            <Switch checked={form.usesPackage} onCheckedChange={(v) => setForm({ ...form, usesPackage: v })} />
          </label>
          {!policy.solo && (
          <label className="flex items-center justify-between gap-3 py-3 text-sm text-pt-ink">
            <span>
              Text reminders (SMS)
              <span className="block text-xs text-pt-muted">
                {policy.smsAvailable
                  ? 'A text the day before each visit, to patients who aren’t on WhatsApp with Joy (Joy reminds the rest).'
                  : 'Not available yet: Rehabify is setting up texting. Joy already reminds patients on WhatsApp.'}
              </span>
            </span>
            <Switch checked={form.sms} disabled={!policy.smsAvailable && !form.sms} onCheckedChange={(v) => setForm({ ...form, sms: v })} />
          </label>
          )}
        </div>
        <p className="text-xs text-pt-muted">Tell patients your rule before they book. {policy.solo ? 'Rehabify’s patients are never charged these fees.' : 'Patients Rehabify referred are never charged fees automatically.'}</p>
        <div className="flex justify-end">
          <Button className={primaryButtonClass} onClick={submit} disabled={busy}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Save
          </Button>
        </div>
      </div>
    </Panel>
  )
}
