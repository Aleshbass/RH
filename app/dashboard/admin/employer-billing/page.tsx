'use client'

import { useMemo, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Briefcase, Download, Plus } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { AdminPage, EmptyState, PageHeader, Panel, StatusBadge } from '@/components/admin/ui'
import type { Id } from '@/convex/_generated/dataModel'

type Employer = {
  _id: Id<'employerAccounts'>
  name: string
  code: string
  active: boolean
  emailDomains: string[]
  perEmployeeYearlyNaira: number | null
  creditLimitNaira: number | null
  contactName: string | null
  contactEmail: string | null
  balanceKobo: number
  monthVisits: number
  monthSpendKobo: number
  staffThisMonth: number
}
type StatementRow = { at: number; kind: 'top_up' | 'visit' | 'refund' | 'adjustment'; amountKobo: number; employee: string | null; service: string | null; visitAt: number | null; bookingCode: string | null; note: string | null }
type Statement = { employer: { name: string; code: string; balanceKobo: number }; rows: StatementRow[]; totals: { spent: number; refunded: number; paidIn: number } } | null
type SaveArgs = {
  id?: Id<'employerAccounts'>
  name: string
  code: string
  active: boolean
  emailDomains: string[]
  perEmployeeYearlyNaira?: number
  creditLimitNaira?: number
  contactName?: string
  contactEmail?: string
}

// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
const listRef = makeFunctionReference<'query', Record<string, never>, Employer[]>('employers:list')
const saveRef = makeFunctionReference<'mutation', SaveArgs, { id: Id<'employerAccounts'> }>('employers:save')
const moneyRef = makeFunctionReference<
  'mutation',
  { employerId: Id<'employerAccounts'>; kind: 'top_up' | 'adjustment'; amountNaira: number; note?: string },
  { balanceKobo: number }
>('employers:recordMoney')
const statementRef = makeFunctionReference<'query', { employerId: Id<'employerAccounts'>; from: number; to: number }, Statement>('employers:statement')

const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString('en-NG')}`
const KIND: Record<StatementRow['kind'], string> = { top_up: 'Payment received', visit: 'Visit', refund: 'Refund', adjustment: 'Adjustment' }
const blank = { name: '', code: '', active: true, domains: '', yearly: '', credit: '', contactName: '', contactEmail: '' }
const num = (s: string) => (s.trim() ? Number(s.replace(/[^\d.]/g, '')) : undefined)

/**
 * Admin › Employer billing (convex/employers.ts): companies that pay for their staff's Rehabify
 * Care visits. Staff enter the company code at checkout; each visit comes off the balance.
 */
export default function EmployerBillingPage() {
  const employers = useQuery(listRef, {})
  const save = useMutation(saveRef)
  const recordMoney = useMutation(moneyRef)
  const [form, setForm] = useState<typeof blank & { id?: Id<'employerAccounts'> }>(blank)
  const [showForm, setShowForm] = useState(false)
  const [selected, setSelected] = useState<Id<'employerAccounts'> | null>(null)
  const [money, setMoney] = useState({ kind: 'top_up' as 'top_up' | 'adjustment', amount: '', note: '' })
  const [month, setMonth] = useState(format(new Date(), 'yyyy-MM'))
  const [busy, setBusy] = useState(false)

  const range = useMemo(() => {
    const [y, m] = month.split('-').map(Number)
    return { from: Date.UTC(y, m - 1, 1), to: Date.UTC(y, m, 1) }
  }, [month])
  const statement = useQuery(statementRef, selected ? { employerId: selected, ...range } : 'skip')
  const current = employers?.find((e) => e._id === selected) ?? null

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

  const edit = (e: Employer) => {
    setForm({
      id: e._id,
      name: e.name,
      code: e.code,
      active: e.active,
      domains: e.emailDomains.join(', '),
      yearly: e.perEmployeeYearlyNaira ? String(e.perEmployeeYearlyNaira) : '',
      credit: e.creditLimitNaira ? String(e.creditLimitNaira) : '',
      contactName: e.contactName ?? '',
      contactEmail: e.contactEmail ?? '',
    })
    setShowForm(true)
  }

  const downloadCsv = () => {
    if (!statement) return
    const lines = [
      ['Date', 'Type', 'Employee', 'Service', 'Visit date', 'Booking', 'Amount (NGN)', 'Note'],
      ...statement.rows.map((r) => [
        format(r.at, 'yyyy-MM-dd'),
        KIND[r.kind],
        r.employee ?? '',
        r.service ?? '',
        r.visitAt ? format(r.visitAt, 'yyyy-MM-dd') : '',
        r.bookingCode ?? '',
        (r.amountKobo / 100).toFixed(2),
        r.note ?? '',
      ]),
    ]
    const csv = lines.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${statement.employer.code}-statement-${month}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Partners"
        title="Employer billing"
        description="Companies that pay for their staff’s physiotherapy. Staff enter the company code at checkout; each visit comes off the employer’s balance at the standard price."
        actions={
          <Button
            onClick={() => {
              setForm(blank)
              setShowForm(true)
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" /> New employer
          </Button>
        }
      />

      {showForm && (
        <Panel title={form.id ? `Edit ${form.name}` : 'New employer'}>
          <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2 sm:px-6">
            <label className="space-y-1 text-sm">
              <span className="font-medium">Company name</span>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">Company code (what staff type)</span>
              <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="e.g. ACMEHEALTH" />
            </label>
            <label className="space-y-1 text-sm sm:col-span-2">
              <span className="font-medium">Work email domains (optional, comma-separated)</span>
              <Input value={form.domains} onChange={(e) => setForm({ ...form, domains: e.target.value })} placeholder="acme.com, acme.ng" />
              <span className="block text-xs text-neutral-500">Set them and staff must book with their work email.</span>
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">Yearly limit per employee (₦, optional)</span>
              <Input inputMode="decimal" value={form.yearly} onChange={(e) => setForm({ ...form, yearly: e.target.value })} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">Credit limit (₦, invoiced monthly)</span>
              <Input inputMode="decimal" value={form.credit} onChange={(e) => setForm({ ...form, credit: e.target.value })} placeholder="Empty: they pay before visits" />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">HR contact name</span>
              <Input value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">HR contact email</span>
              <Input value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v })} /> Code works at checkout
            </label>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="outline" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
              <Button
                disabled={busy}
                onClick={async () => {
                  const ok = await run(
                    () =>
                      save({
                        ...(form.id ? { id: form.id } : {}),
                        name: form.name,
                        code: form.code,
                        active: form.active,
                        emailDomains: form.domains.split(',').map((d) => d.trim()).filter(Boolean),
                        perEmployeeYearlyNaira: num(form.yearly),
                        creditLimitNaira: num(form.credit),
                        contactName: form.contactName || undefined,
                        contactEmail: form.contactEmail || undefined,
                      }),
                    'Saved'
                  )
                  if (ok) setShowForm(false)
                }}
              >
                Save
              </Button>
            </div>
          </div>
        </Panel>
      )}

      <Panel title="Employers">
        {employers === undefined ? (
          <Skeleton className="m-5 h-24 rounded-xl" />
        ) : employers.length === 0 ? (
          <EmptyState icon={<Briefcase />} title="No employers yet" description="Add a company once it has agreed to pay for its staff’s care." />
        ) : (
          <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {employers.map((e) => (
              <li key={e._id} className="flex flex-wrap items-center gap-3 px-5 py-4 text-sm sm:px-6">
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setSelected(selected === e._id ? null : e._id)}>
                  <p className="font-semibold">
                    {e.name} <span className="font-mono text-xs text-neutral-500">{e.code}</span>
                  </p>
                  <p className="text-xs text-neutral-500">
                    This month: {e.monthVisits} visit{e.monthVisits === 1 ? '' : 's'}, {naira(e.monthSpendKobo)}, {e.staffThisMonth} staff
                    {e.creditLimitNaira ? ` · invoiced monthly (limit ₦${e.creditLimitNaira.toLocaleString('en-NG')})` : ' · pays in advance'}
                  </p>
                </button>
                <StatusBadge tone={e.balanceKobo < 0 ? 'amber' : 'green'}>Balance {naira(e.balanceKobo)}</StatusBadge>
                {!e.active && <StatusBadge tone="neutral">Off</StatusBadge>}
                <Button size="sm" variant="ghost" onClick={() => edit(e)}>
                  Edit
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {current && (
        <Panel title={`${current.name}: money and statement`}>
          <div className="space-y-5 px-5 pb-5 text-sm sm:px-6">
            <div className="flex flex-wrap items-end gap-2">
              <select
                value={money.kind}
                onChange={(e) => setMoney({ ...money, kind: e.target.value as 'top_up' | 'adjustment' })}
                className="h-9 rounded-xl border border-black/10 bg-white px-3 text-sm dark:border-white/10 dark:bg-white/[0.04]"
              >
                <option value="top_up">Payment received</option>
                <option value="adjustment">Adjustment (+ or −)</option>
              </select>
              <Input className="h-9 w-40" inputMode="decimal" placeholder="Amount (₦)" value={money.amount} onChange={(e) => setMoney({ ...money, amount: e.target.value })} />
              <Input className="h-9 min-w-[12rem] flex-1" placeholder={money.kind === 'adjustment' ? 'Why (required)' : 'Transfer reference (optional)'} value={money.note} onChange={(e) => setMoney({ ...money, note: e.target.value })} />
              <Button
                size="sm"
                className="h-9"
                disabled={busy || !money.amount.trim()}
                onClick={async () => {
                  const amount = Number(money.amount.replace(/[^\d.-]/g, ''))
                  if (await run(() => recordMoney({ employerId: current._id, kind: money.kind, amountNaira: amount, note: money.note || undefined }), 'Recorded')) {
                    setMoney({ kind: 'top_up', amount: '', note: '' })
                  }
                }}
              >
                Record
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">Statement for</span>
              <Input type="month" className="h-9 w-44" value={month} onChange={(e) => setMonth(e.target.value)} />
              <Button size="sm" variant="outline" className="h-9 gap-1.5" disabled={!statement || statement.rows.length === 0} onClick={downloadCsv}>
                <Download className="h-3.5 w-3.5" /> CSV for the employer
              </Button>
            </div>
            {statement === undefined ? (
              <Skeleton className="h-20 rounded-xl" />
            ) : !statement || statement.rows.length === 0 ? (
              <p className="text-neutral-500">Nothing this month.</p>
            ) : (
              <>
                <p className="text-neutral-600 dark:text-neutral-300">
                  Visits {naira(statement.totals.spent)} · refunds {naira(statement.totals.refunded)} · paid in {naira(statement.totals.paidIn)}
                </p>
                <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                  {statement.rows.map((r, i) => (
                    <li key={i} className="flex flex-wrap justify-between gap-2 py-2">
                      <span>
                        {format(r.at, 'd MMM')} · {KIND[r.kind]}
                        {r.employee ? ` · ${r.employee}` : ''}
                        {r.service ? ` · ${r.service}` : ''}
                        {r.note ? ` · ${r.note}` : ''}
                      </span>
                      <span className={r.amountKobo < 0 ? 'tabular-nums' : 'tabular-nums text-[#15803d]'}>{naira(r.amountKobo)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className="text-xs text-neutral-500">
              Statements show names, dates, services and prices only, never health details. Payouts to physios come from the Paystack balance as usual, so keep it funded when employers pay by bank transfer.
            </p>
          </div>
        </Panel>
      )}
    </AdminPage>
  )
}
