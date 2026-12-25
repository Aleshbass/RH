'use client'

/** What's left with each AI provider, when it runs out and when to top up. */

import { useState, type ReactNode } from 'react'
import { useMutation } from 'convex/react'
import { AlertTriangle, CheckCircle2, HelpCircle, XCircle } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { StatusBadge, cardClass, primaryButtonClass, softButtonClass } from '@/components/admin/ui'
import { cn } from '@/lib/utils'
import { BalanceForecast } from './AiCharts'
import { longDate, setCreditRef, usd, whole, type Balance } from './aiApi'

const LEVEL = {
  ok: { tone: 'green', label: 'Enough', Icon: CheckCircle2 },
  low: { tone: 'amber', label: 'Almost finished', Icon: AlertTriangle },
  empty: { tone: 'red', label: 'Finished', Icon: XCircle },
  unknown: { tone: 'neutral', label: 'Not known', Icon: HelpCircle },
} as const

export const amount = (n: number, unit: Balance['unit']) => (unit === 'usd' ? usd(n) : whole(n))

/** The forecast in words */
function outlook(b: Balance, now: number): string {
  const f = b.forecast
  if (f.level === 'empty') return f.suggestUsd ? `Top up now. $${f.suggestUsd} lasts about 30 days.` : 'Top up now.'
  if (b.left === null) return b.outOfCreditAt ? 'Top up now.' : `${b.label} doesn’t say what’s left. Type in the credit shown on its billing page and we’ll count down from there.`
  if (f.renewsFirst && b.resetsAt) return `Lasts until it refills on ${longDate(b.resetsAt)}.`
  if (f.perDay <= 0) return 'Nothing used in the last 4 weeks.'
  if (f.runsOutAt === null) return 'Lasts more than a year at this pace.'
  const days = Math.max(1, Math.round(f.daysLeft ?? 0))
  const topUp = f.topUpBy !== null && f.topUpBy <= now ? 'Top up now' : `Top up by ${longDate(f.topUpBy ?? now)}`
  return `Runs out around ${longDate(f.runsOutAt)} (${days} day${days === 1 ? '' : 's'}). ${topUp}${f.suggestUsd ? `: $${f.suggestUsd} more lasts 30 days` : ''}.`
}

export function CreditCards({ balances, now, children }: { balances: Balance[]; now: number; children?: ReactNode }) {
  const [editing, setEditing] = useState<Balance | null>(null)
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {balances.map((b) => {
          const level = LEVEL[b.forecast.level]
          const color = b.forecast.level === 'empty' ? '#dc2626' : b.forecast.level === 'low' ? 'var(--ai-1)' : 'var(--ai-5)'
          return (
            <div key={b.provider} className={cn(cardClass, 'flex flex-col p-5', b.forecast.level === 'empty' && 'ring-1 ring-rose-300 dark:ring-rose-500/40', b.forecast.level === 'low' && 'ring-1 ring-amber-300/70 dark:ring-amber-500/30')}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-rh-ink dark:text-white">
                  {b.label}
                  {b.plan && <span className="ml-1.5 text-xs font-normal text-neutral-500 dark:text-neutral-400">{b.plan.charAt(0).toUpperCase() + b.plan.slice(1)} plan</span>}
                </p>
                <StatusBadge tone={level.tone}>
                  <level.Icon className="mr-1 h-3 w-3" />
                  {level.label}
                </StatusBadge>
              </div>
              <p className="mt-3 text-2xl font-semibold tracking-tight text-rh-ink dark:text-white">
                {b.left !== null ? (
                  <>
                    {amount(b.left, b.unit)}
                    <span className="ml-1.5 text-sm font-normal text-neutral-500 dark:text-neutral-400">
                      {b.limit ? `of ${whole(b.limit)} credits left` : b.unit === 'credits' ? 'credits left' : b.source === 'entered' ? 'left (our estimate)' : 'left'}
                    </span>
                  </>
                ) : b.forecast.level === 'empty' ? (
                  'No credit'
                ) : (
                  '—'
                )}
              </p>
              {b.left !== null && b.left > 0 && (
                <div className="mt-2">
                  <BalanceForecast history={b.history} left={b.left} runsOutAt={b.forecast.runsOutAt} renewsAt={b.resetsAt} format={(n) => amount(n, b.unit)} color={color} now={now} />
                </div>
              )}
              <p className="mt-3 text-[13px] leading-relaxed text-neutral-600 dark:text-neutral-300">{outlook(b, now)}</p>
              <div className="mt-auto flex items-center justify-between gap-2 pt-3 text-xs text-neutral-500 dark:text-neutral-400">
                <span>
                  {b.error ? `Last check failed: ${b.error}` : b.checkedAt ? `${b.source === 'entered' ? 'Set' : 'Checked'} ${new Date(b.checkedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}
                </span>
                {b.canEnter && (
                  <button type="button" onClick={() => setEditing(b)} className="shrink-0 rounded-full bg-rh-honeydew px-3 py-1 font-medium text-rh-ink transition-colors hover:bg-[#e2f7d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-lime dark:bg-white/[0.06] dark:text-white dark:hover:bg-white/[0.1]">
                    {b.source === 'entered' ? 'Update credit' : 'Set credit'}
                  </button>
                )}
              </div>
            </div>
          )
        })}
        {children}
      </div>
      <CreditDialog key={editing?.provider ?? 'none'} balance={editing} onClose={() => setEditing(null)} />
    </>
  )
}

function CreditDialog({ balance, onClose }: { balance: Balance | null; onClose: () => void }) {
  const save = useMutation(setCreditRef)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (credit: number | null) => {
    if (!balance) return
    if (credit !== null && (!Number.isFinite(credit) || credit < 0)) return setError('Enter an amount in US dollars, for example 25.')
    setBusy(true)
    setError('')
    try {
      await save({ provider: balance.provider, usd: credit })
      onClose()
    } catch {
      setError('That didn’t save. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={balance !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md rounded-2xl">
        <DialogHeader>
          <DialogTitle>{balance?.label} credit</DialogTitle>
          <DialogDescription>Type the credit shown on {balance?.label}’s billing page. We take off what we use from now on, and warn you before it finishes.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void submit(value.trim() === '' ? NaN : Number(value))
          }}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <Label htmlFor="ai-credit">Credit in US dollars</Label>
            <Input id="ai-credit" inputMode="decimal" placeholder="25" value={value} onChange={(event) => setValue(event.target.value)} aria-invalid={Boolean(error)} aria-describedby={error ? 'ai-credit-error' : undefined} autoFocus />
            {error && (
              <p id="ai-credit-error" className="text-xs text-rose-600 dark:text-rose-300">
                {error}
              </p>
            )}
          </div>
          <div className="flex justify-end gap-2">
            {balance?.source === 'entered' && (
              <Button type="button" className={softButtonClass} disabled={busy} onClick={() => void submit(null)}>
                Stop counting
              </Button>
            )}
            <Button type="submit" className={primaryButtonClass} disabled={busy}>
              {busy ? 'Saving…' : 'Save credit'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
