'use client'

import { useEffect, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Percent } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { AdminPage, EmptyState, PageHeader, Panel, StatusBadge } from '@/components/admin/ui'
import type { Id } from '@/convex/_generated/dataModel'

type Code = {
  _id: Id<'promoCodes'>
  code: string
  kind: 'percent' | 'amount'
  value: number
  maxUses?: number
  uses: number
  newPatientsOnly: boolean
  expiresAt?: number
  active: boolean
  note?: string
  discountGivenNaira: number
}
type Referral = { enabled: boolean; friendDiscountNaira: number; referrerRewardNaira: number; rewardDays: number }
type Data = { codes: Code[]; referral: Referral; referralStats: { friendsBooked: number; discountGivenNaira: number } }

// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
const listRef = makeFunctionReference<'query', Record<string, never>, Data>('promoCodes:adminList')
const saveRef = makeFunctionReference<
  'mutation',
  { id?: Id<'promoCodes'>; code: string; kind: 'percent' | 'amount'; value: number; maxUses?: number; newPatientsOnly: boolean; expiresAt?: number; active: boolean; note?: string },
  { id: Id<'promoCodes'> }
>('promoCodes:adminSaveCode')
const referralRef = makeFunctionReference<'mutation', Referral, { success: boolean }>('promoCodes:adminSaveReferral')

const blank = { code: '', kind: 'percent' as 'percent' | 'amount', value: '10', maxUses: '', newPatientsOnly: true, expires: '', note: '' }

/**
 * Promo codes and invite-a-friend for Rehabify Care bookings (convex/promoCodes.ts). Discounts
 * come out of Rehabify's share, never the physio's payout, and are capped so Rehabify doesn't go
 * below zero on a booking.
 */
export default function AdminPromoCodesPage() {
  const data = useQuery(listRef, {})
  const save = useMutation(saveRef)
  const saveReferral = useMutation(referralRef)
  const [form, setForm] = useState(blank)
  const [ref, setRef] = useState<Referral | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (data && !ref) setRef(data.referral)
  }, [data, ref])

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try {
      await fn()
      toast.success(done)
      return true
    } catch (err) {
      toast.error((err as { data?: string })?.data ?? 'Couldn’t save that.')
      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Marketplace"
        title="Promo codes"
        description="Money off Rehabify Care bookings, from Rehabify's share only (the physio is paid the same). Patients enter codes when they book."
      />

      <Panel title="New code">
        <div className="grid gap-3 px-5 pb-5 sm:grid-cols-3 sm:px-6">
          <Input placeholder="CODE" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
          <div className="flex gap-2">
            <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as 'percent' | 'amount' })} className="h-9 rounded-xl border border-black/10 bg-white px-2 text-sm dark:border-white/10 dark:bg-white/[0.04]">
              <option value="percent">% off</option>
              <option value="amount">₦ off</option>
            </select>
            <Input type="number" min={1} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
          </div>
          <Input type="number" min={1} placeholder="Uses (blank = no limit)" value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: e.target.value })} />
          <label className="space-y-1 text-xs text-neutral-500">
            Ends (optional)
            <Input type="date" value={form.expires} onChange={(e) => setForm({ ...form, expires: e.target.value })} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={form.newPatientsOnly} onCheckedChange={(v) => setForm({ ...form, newPatientsOnly: v })} />
            First booking only
          </label>
          <Input placeholder="Note (campaign, partner…)" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          <div className="sm:col-span-3">
            <Button
              disabled={busy || form.code.trim().length < 3 || !(Number(form.value) > 0)}
              onClick={async () => {
                const ok = await run(
                  () =>
                    save({
                      code: form.code,
                      kind: form.kind,
                      value: Number(form.value),
                      maxUses: form.maxUses ? Number(form.maxUses) : undefined,
                      newPatientsOnly: form.newPatientsOnly,
                      expiresAt: form.expires ? new Date(`${form.expires}T23:59:59+01:00`).getTime() : undefined,
                      active: true,
                      note: form.note || undefined,
                    }),
                  'Code created'
                )
                if (ok) setForm(blank)
              }}
            >
              Create code
            </Button>
          </div>
        </div>
      </Panel>

      <Panel title="Codes">
        {data === undefined ? (
          <Skeleton className="m-5 h-24 rounded-xl" />
        ) : data.codes.length === 0 ? (
          <EmptyState icon={<Percent />} title="No codes yet" description="Codes you create appear here with how often they were used." />
        ) : (
          <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {data.codes.map((c) => (
              <li key={c._id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm sm:px-6">
                <span className="font-mono font-semibold">{c.code}</span>
                <span>{c.kind === 'percent' ? `${c.value}% off` : `₦${c.value.toLocaleString('en-NG')} off`}</span>
                {c.newPatientsOnly && <StatusBadge>First booking</StatusBadge>}
                <span className="text-neutral-500">
                  {c.uses}
                  {c.maxUses ? ` of ${c.maxUses}` : ''} used · ₦{c.discountGivenNaira.toLocaleString('en-NG')} given
                  {c.expiresAt ? ` · ends ${format(c.expiresAt, 'd MMM yyyy')}` : ''}
                  {c.note ? ` · ${c.note}` : ''}
                </span>
                <label className="ml-auto flex items-center gap-2 text-xs">
                  {c.active ? 'On' : 'Off'}
                  <Switch
                    checked={c.active}
                    disabled={busy}
                    onCheckedChange={(active) =>
                      void run(
                        () => save({ id: c._id, code: c.code, kind: c.kind, value: c.value, maxUses: c.maxUses, newPatientsOnly: c.newPatientsOnly, expiresAt: c.expiresAt, active, note: c.note }),
                        active ? 'Code on' : 'Code off'
                      )
                    }
                  />
                </label>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel
        title="Invite a friend"
        description={
          data
            ? `Each patient gets an invite code to share. ${data.referralStats.friendsBooked} friends have booked with one (₦${data.referralStats.discountGivenNaira.toLocaleString('en-NG')} given).`
            : undefined
        }
      >
        {ref && (
          <div className="grid gap-3 px-5 pb-5 sm:grid-cols-4 sm:px-6">
            <label className="flex items-center gap-2 text-sm sm:col-span-4">
              <Switch checked={ref.enabled} onCheckedChange={(enabled) => setRef({ ...ref, enabled })} />
              Invite codes on
            </label>
            <label className="space-y-1 text-xs text-neutral-500">
              Friend gets (₦ off first visit)
              <Input type="number" min={0} value={ref.friendDiscountNaira} onChange={(e) => setRef({ ...ref, friendDiscountNaira: Number(e.target.value) })} />
            </label>
            <label className="space-y-1 text-xs text-neutral-500">
              Inviter gets (₦ off next visit)
              <Input type="number" min={0} value={ref.referrerRewardNaira} onChange={(e) => setRef({ ...ref, referrerRewardNaira: Number(e.target.value) })} />
            </label>
            <label className="space-y-1 text-xs text-neutral-500">
              Reward lasts (days)
              <Input type="number" min={7} value={ref.rewardDays} onChange={(e) => setRef({ ...ref, rewardDays: Number(e.target.value) })} />
            </label>
            <div className="flex items-end">
              <Button disabled={busy} onClick={() => void run(() => saveReferral(ref), 'Saved')}>
                Save
              </Button>
            </div>
          </div>
        )}
      </Panel>
    </AdminPage>
  )
}
