'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Switch } from '@/components/ui/switch'
import { Panel, StatusBadge } from '@/components/admin/ui'
import { TwoFactorSetup, securityStatusRef, syncTwoFactor } from '@/components/admin/shell/AdminTwoFactorGate'

type Overview = {
  twoFactorRequired: boolean
  adminIdleMinutes: number
  staffIdleMinutes: number
  admins: { userId: Id<'users'>; name: string; email: string | null; twoFactorEnabled: boolean; checkedAt: number | null }[]
}

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const overviewRef = makeFunctionReference<'query', Record<string, never>, Overview>('adminSecurity:getOverview')
const saveRef = makeFunctionReference<'mutation', { twoFactorRequired?: boolean; adminIdleMinutes?: number; staffIdleMinutes?: number }, { success: boolean }>(
  'adminSecurity:setSecuritySettings'
)

const IDLE = [
  { value: 0, label: 'Never' },
  { value: 15, label: '15 minutes' },
  { value: 30, label: '30 minutes' },
  { value: 60, label: '1 hour' },
  { value: 120, label: '2 hours' },
  { value: 480, label: '8 hours' },
]

/**
 * Admin › Admin access › Security: require two-step sign-in for every admin (each admin's status
 * from Clerk), and sign out after no activity (admin console, clinician and clinic dashboards).
 */
export function SecurityPanel() {
  const data = useQuery(overviewRef, {})
  const me = useQuery(securityStatusRef, {})
  const save = useMutation(saveRef)
  const [busy, setBusy] = useState(false)
  const [settingUp, setSettingUp] = useState(false)
  if (!data) return null

  const change = async (patch: Parameters<typeof save>[0], done: string) => {
    setBusy(true)
    try {
      await save(patch)
      toast.success(done)
    } catch (err) {
      toast.error((err as { data?: string })?.data ?? 'Couldn’t change that.')
    } finally {
      setBusy(false)
    }
  }
  const missing = data.admins.filter((a) => !a.twoFactorEnabled).length

  return (
    <Panel title="Security" description="Two-step sign-in for admins, and signing out after no activity.">
      <div className="space-y-5 px-5 pb-5 sm:px-6">
        <label className="flex items-start justify-between gap-4">
          <span>
            <span className="block text-sm font-semibold">Require two-step sign-in for admins</span>
            <span className="block text-sm text-neutral-500">
              A code from their phone as well as their password. Admins without it set it up before the console opens.
              {missing > 0 && ` ${missing} admin${missing === 1 ? ' hasn’t' : 's haven’t'} turned it on yet.`}
            </span>
          </span>
          <Switch
            checked={data.twoFactorRequired}
            disabled={busy}
            onCheckedChange={(on) => void change({ twoFactorRequired: on }, on ? 'Two-step sign-in required for admins' : 'No longer required')}
          />
        </label>

        {me && !me.twoFactorEnabled && (
          <div className="rounded-2xl bg-neutral-50 p-4 dark:bg-white/[0.04]">
            <p className="mb-3 text-sm">Your account doesn’t have two-step sign-in yet.</p>
            {settingUp ? (
              <TwoFactorSetup onDone={() => void syncTwoFactor().then(() => setSettingUp(false))} />
            ) : (
              <button type="button" className="text-sm font-medium underline underline-offset-2" onClick={() => setSettingUp(true)}>
                Set it up now
              </button>
            )}
          </div>
        )}

        <ul className="divide-y divide-black/[0.05] text-sm dark:divide-white/[0.06]">
          {data.admins.map((a) => (
            <li key={a.userId} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 truncate">
                {a.name}
                {a.email && <span className="ml-2 text-neutral-500">{a.email}</span>}
              </span>
              {a.twoFactorEnabled ? <StatusBadge tone="green">Two-step on</StatusBadge> : <StatusBadge tone="amber">{a.checkedAt ? 'Off' : 'Not checked yet'}</StatusBadge>}
            </li>
          ))}
        </ul>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="block font-semibold">Admin console signs out after</span>
            <select
              className="h-9 w-full rounded-xl border border-black/10 bg-white px-3 dark:border-white/10 dark:bg-white/[0.04]"
              value={data.adminIdleMinutes}
              disabled={busy}
              onChange={(e) => void change({ adminIdleMinutes: Number(e.target.value) }, 'Saved')}
            >
              {IDLE.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label} of no activity
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="block font-semibold">Clinician and clinic dashboards sign out after</span>
            <select
              className="h-9 w-full rounded-xl border border-black/10 bg-white px-3 dark:border-white/10 dark:bg-white/[0.04]"
              value={data.staffIdleMinutes}
              disabled={busy}
              onChange={(e) => void change({ staffIdleMinutes: Number(e.target.value) }, 'Saved')}
            >
              {IDLE.filter((o) => o.value === 0 || o.value >= 30).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label} of no activity
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </Panel>
  )
}
