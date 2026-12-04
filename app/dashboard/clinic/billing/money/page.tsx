'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { ChevronLeft, ChevronRight, Download, Plus, Trash2, Wallet } from '@/components/icons'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { BillingTabs } from '@/components/clinic/billing/BillingTabs'
import { ConfirmDrawer, Field, FormDrawer, downloadCsv, inputClass, rowClass, selectClass } from '@/components/clinic/formKit'
import { ChoiceChips } from '@/components/clinic/attendance/shared'
import { EmptyState, PageShell, Panel, StatTile, StatusBadge, formatNaira, primaryButtonClass } from '@/components/clinic/ui'
import { dateInputToMs, errorText, msToDateInput, numberOrUndefined } from '@/components/clinic/hmo/hmoApi'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'

type Rule = { kind: 'per_visit' | 'percent' | 'salary'; amount: number; bonusKind: 'per_visit' | 'percent' | null; bonusAmount: number | null }
type StaffRow = {
  clinicianId: Id<'users'>
  name: string
  rule: Rule | null
  visits: number
  valueNaira: number | null
  unpricedVisits: number
  dueNaira: number
  paid: { amountNaira: number; paidAt: number; method: string | null } | null
}
type Expense = { _id: Id<'clinicExpenses'>; spentAt: number; category: string; amountNaira: number; paidTo: string | null; note: string | null; monthly: boolean; repeated: boolean }
type Month =
  | { allowed: false }
  | {
      allowed: true
      month: string
      isCurrent: boolean
      categories: string[]
      income: { patientsNaira: number; feesNaira: number; hmoNaira: number; totalNaira: number; payments: number }
      costs: { expensesNaira: number; suppliesNaira: number; staffNaira: number; totalNaira: number }
      profitNaira: number
      staff: StaffRow[]
      expenses: Expense[]
    }

const monthRef = makeFunctionReference<'query', { month?: string }, Month>('clinicMoney:getMonth')
const trendRef = makeFunctionReference<'query', { month?: string }, { month: string; inNaira: number; costNaira: number; profitNaira: number }[] | null>(
  'clinicMoney:getTrend'
)
const setRuleRef = makeFunctionReference<
  'mutation',
  { clinicianId: Id<'users'>; kind: 'per_visit' | 'percent' | 'salary' | 'none'; amount?: number; bonusKind?: 'per_visit' | 'percent'; bonusAmount?: number },
  { success: boolean }
>('clinicMoney:setPayRule')
const markPaidRef = makeFunctionReference<
  'mutation',
  { clinicianId: Id<'users'>; month: string; amountNaira: number; visits: number; method?: string; note?: string },
  { success: boolean }
>('clinicMoney:markPaid')
const undoPaidRef = makeFunctionReference<'mutation', { clinicianId: Id<'users'>; month: string }, { success: boolean }>('clinicMoney:undoPaid')
const saveExpenseRef = makeFunctionReference<
  'mutation',
  { expenseId?: Id<'clinicExpenses'>; spentAt: number; category: string; amountNaira: number; paidTo?: string; note?: string; monthly?: boolean },
  { expenseId: Id<'clinicExpenses'> }
>('clinicMoney:saveExpense')
const deleteExpenseRef = makeFunctionReference<'mutation', { expenseId: Id<'clinicExpenses'> }, { success: boolean }>('clinicMoney:deleteExpense')

const shift = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number)
  const i = y * 12 + (m - 1) + by
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`
}
const monthLabel = (month: string) => format(new Date(`${month}-15T12:00:00`), 'MMMM yyyy')
const ruleText = (rule: Rule | null) => {
  if (!rule) return 'Pay not set'
  const part = (kind: string, amount: number) => (kind === 'per_visit' ? `${formatNaira(amount)} a visit` : kind === 'percent' ? `${amount}% of their visits` : `${formatNaira(amount)} a month`)
  return part(rule.kind, rule.amount) + (rule.bonusKind && rule.bonusAmount ? ` + ${part(rule.bonusKind, rule.bonusAmount)}` : '')
}

/**
 * Billing › Staff pay & expenses: each clinician's pay for the month from their attended visits,
 * the clinic's expenses, and what's left: the month's profit.
 */
export default function ClinicMoneyPage() {
  const { canUse, requireFullAccess } = useClinicAccess()
  const [month, setMonth] = useState<string | undefined>(undefined)
  const data = useQuery(monthRef, canUse('billing') ? (month ? { month } : {}) : 'skip')
  const trend = useQuery(trendRef, data?.allowed ? { month: data.month } : 'skip')
  const [ruleFor, setRuleFor] = useState<StaffRow | null>(null)
  const [payFor, setPayFor] = useState<StaffRow | null>(null)
  const [expense, setExpense] = useState<Expense | 'new' | null>(null)
  const [removing, setRemoving] = useState<Expense | null>(null)
  const [busy, setBusy] = useState(false)
  const undoPaid = useMutation(undoPaidRef)
  const deleteExpense = useMutation(deleteExpenseRef)
  const act = (name: string, fn: () => void) => requireFullAccess(name, fn, { allowBillingReadOnly: true })

  if (data === undefined) {
    return (
      <PageShell title="Staff pay & expenses">
        <BillingTabs />
        <Skeleton className="h-64 rounded-xl" />
      </PageShell>
    )
  }
  if (!data.allowed) {
    return (
      <PageShell title="Staff pay & expenses">
        <BillingTabs />
        <Panel>
          <EmptyState icon={<Wallet className="h-8 w-8" />} title="Only the owner can see this" description="Pay and profit are private to the clinic owner and team members with full access." />
        </Panel>
      </PageShell>
    )
  }

  const exportMonth = () =>
    downloadCsv(
      `Clinic money ${data.month}`,
      ['Section', 'Date', 'Item', 'Detail', 'Amount (NGN)'],
      [
        ['Money in', '', 'Patients (after fees)', `${data.income.payments} payments`, data.income.patientsNaira],
        ['Money in', '', 'HMOs', '', data.income.hmoNaira],
        ...data.staff.map((s) => ['Staff pay', s.paid ? format(s.paid.paidAt, 'yyyy-MM-dd') : '', s.name, `${s.visits} visits · ${ruleText(s.rule)}`, s.paid?.amountNaira ?? s.dueNaira]),
        ...data.expenses.map((e) => ['Expense', format(e.spentAt, 'yyyy-MM-dd'), e.category, [e.paidTo, e.note].filter(Boolean).join(' · '), e.amountNaira]),
        ['Supplies', '', 'Bought in Inventory', '', data.costs.suppliesNaira],
        ['Profit', '', '', '', data.profitNaira],
      ]
    )

  const maxBar = Math.max(1, ...(trend ?? []).map((t) => Math.max(t.inNaira, t.costNaira)))

  return (
    <PageShell
      title="Staff pay & expenses"
      description="What each clinician earned, what the clinic spent, and the month's profit."
      info="Money in is what patients paid (after Paystack fees on online payments) plus what HMOs paid, in the month. Costs are your expenses, supplies bought in Inventory and staff pay (as marked paid, or as worked out if not paid yet). Pay is worked out from attended visits."
      actions={
        <>
          <Button size="sm" variant="outline" onClick={exportMonth}>
            <Download className="mr-1.5 h-4 w-4" />
            Spreadsheet
          </Button>
          <Button size="sm" className={primaryButtonClass} onClick={() => act('Add expense', () => setExpense('new'))}>
            <Plus className="mr-1.5 h-4 w-4" />
            Add expense
          </Button>
        </>
      }
    >
      <BillingTabs />

      <div className="flex items-center gap-2">
        <Button size="icon" variant="outline" className="h-9 w-9" aria-label="Previous month" onClick={() => setMonth(shift(data.month, -1))}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <p className="min-w-36 text-center text-sm font-semibold text-pt-ink">{monthLabel(data.month)}</p>
        <Button size="icon" variant="outline" className="h-9 w-9" aria-label="Next month" disabled={data.isCurrent} onClick={() => setMonth(shift(data.month, 1))}>
          <ChevronRight className="h-4 w-4" />
        </Button>
        {data.isCurrent && <span className="text-xs text-pt-muted">So far this month</span>}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile
          label="Money in"
          value={formatNaira(data.income.totalNaira)}
          hint={`Patients ${formatNaira(data.income.patientsNaira)} · HMOs ${formatNaira(data.income.hmoNaira)}`}
          tone="green"
        />
        <StatTile
          label="Costs"
          value={formatNaira(data.costs.totalNaira)}
          hint={`Staff ${formatNaira(data.costs.staffNaira)} · expenses ${formatNaira(data.costs.expensesNaira)} · supplies ${formatNaira(data.costs.suppliesNaira)}`}
        />
        <StatTile label="Profit" value={formatNaira(data.profitNaira)} tone={data.profitNaira < 0 ? 'rose' : 'default'} hint={data.profitNaira < 0 ? 'Costs were more than money in' : undefined} />
      </div>

      {trend && trend.some((t) => t.inNaira || t.costNaira) && (
        <Panel title="Six months" description="Money in (green) and costs (grey). Staff pay counts once marked paid.">
          <div className="flex items-end gap-3 px-5 pb-5 sm:px-6">
            {trend.map((t) => (
              <button key={t.month} type="button" onClick={() => setMonth(t.month)} className="flex flex-1 flex-col items-center gap-1" aria-label={monthLabel(t.month)}>
                <div className="flex h-28 w-full items-end justify-center gap-1">
                  <span className="w-3 rounded-t bg-pt-accent" style={{ height: `${(t.inNaira / maxBar) * 100}%` }} />
                  <span className="w-3 rounded-t bg-pt-line-strong" style={{ height: `${(t.costNaira / maxBar) * 100}%` }} />
                </div>
                <span className={cn('text-[11px]', t.month === data.month ? 'font-semibold text-pt-ink' : 'text-pt-muted')}>{format(new Date(`${t.month}-15T12:00:00`), 'MMM')}</span>
                <span className={cn('text-[11px] tabular-nums', t.profitNaira < 0 ? 'text-pt-rose-fg' : 'text-pt-muted')}>{formatNaira(t.profitNaira)}</span>
              </button>
            ))}
          </div>
        </Panel>
      )}

      <Panel title="Staff pay" description="From attended visits this month. Set how each clinician is paid, then mark it paid.">
        {data.staff.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-pt-muted sm:px-6">No clinicians on your team yet.</p>
        ) : (
          <ul className="divide-y divide-pt-line">
            {data.staff.map((s) => (
              <li key={s.clinicianId} className={rowClass}>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-pt-ink">{s.name}</p>
                  <p className="truncate text-xs text-pt-muted">
                    {s.visits} visit{s.visits === 1 ? '' : 's'} · {ruleText(s.rule)}
                    {s.valueNaira !== null ? ` · visits worth ${formatNaira(s.valueNaira)}` : ''}
                  </p>
                  {s.unpricedVisits > 0 && <p className="text-xs text-pt-amber-fg">{s.unpricedVisits} visit{s.unpricedVisits === 1 ? ' has' : 's have'} no price: add the service in Clinic settings.</p>}
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-semibold tabular-nums text-pt-ink">{formatNaira(s.paid?.amountNaira ?? s.dueNaira)}</p>
                  {s.paid ? <StatusBadge tone="green">Paid {format(s.paid.paidAt, 'd MMM')}</StatusBadge> : s.rule ? <span className="text-xs text-pt-muted">due</span> : null}
                </div>
                <div className="flex shrink-0 flex-col gap-1 sm:flex-row">
                  <Button size="sm" variant="ghost" className="h-8" onClick={() => act('Set pay', () => setRuleFor(s))}>
                    Set pay
                  </Button>
                  {s.paid ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 text-pt-muted"
                      onClick={() =>
                        act('Undo paid', async () => {
                          await undoPaid({ clinicianId: s.clinicianId, month: data.month })
                          toast.success('Marked as not paid')
                        })
                      }
                    >
                      Undo
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" className="h-8" disabled={!s.rule && s.dueNaira === 0 && s.visits === 0} onClick={() => act('Mark paid', () => setPayFor(s))}>
                      Mark paid
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Expenses" description={`${data.expenses.length} this month · ${formatNaira(data.costs.expensesNaira)}`}>
        {data.expenses.length === 0 ? (
          <EmptyState icon={<Wallet className="h-8 w-8" />} title="No expenses this month" description="Add rent, power and diesel, equipment and the rest. Mark rent and other fixed costs as monthly and they repeat by themselves." />
        ) : (
          <ul className="divide-y divide-pt-line">
            {data.expenses.map((e) => (
              <li key={e._id} className={rowClass}>
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => act('Edit expense', () => setExpense(e))}>
                  <p className="truncate text-sm font-medium text-pt-ink">
                    {e.category}
                    {e.monthly && <span className="ml-2 text-xs font-normal text-pt-muted">monthly</span>}
                    {e.repeated && <span className="ml-2 text-xs font-normal text-pt-muted">repeated</span>}
                  </p>
                  <p className="truncate text-xs text-pt-muted">{[format(e.spentAt, 'd MMM'), e.paidTo, e.note].filter(Boolean).join(' · ')}</p>
                </button>
                <p className="shrink-0 text-sm font-semibold tabular-nums text-pt-ink">{formatNaira(e.amountNaira)}</p>
                <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0 text-pt-muted" aria-label="Delete expense" onClick={() => act('Delete expense', () => setRemoving(e))}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <PayRuleDrawer row={ruleFor} onClose={() => setRuleFor(null)} />
      <MarkPaidDrawer row={payFor} month={data.month} onClose={() => setPayFor(null)} />
      <ExpenseDrawer expense={expense} categories={data.categories} month={data.month} onClose={() => setExpense(null)} />
      <ConfirmDrawer
        open={removing !== null}
        onClose={() => setRemoving(null)}
        busy={busy}
        destructive
        title={`Delete ${removing?.category ?? 'expense'}?`}
        description={removing?.monthly ? 'It stops repeating. Copies already made for earlier months stay.' : undefined}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!removing) return
          setBusy(true)
          try {
            await deleteExpense({ expenseId: removing._id })
            toast.success('Expense deleted')
            setRemoving(null)
          } catch (err) {
            toast.error(errorText(err, 'Could not delete it.'))
          } finally {
            setBusy(false)
          }
        }}
      />
    </PageShell>
  )
}

function PayRuleDrawer({ row, onClose }: { row: StaffRow | null; onClose: () => void }) {
  const save = useMutation(setRuleRef)
  const [kind, setKind] = useState<'per_visit' | 'percent' | 'salary' | 'none'>('per_visit')
  const [amount, setAmount] = useState('')
  const [bonusKind, setBonusKind] = useState<'none' | 'per_visit' | 'percent'>('none')
  const [bonus, setBonus] = useState('')
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState<StaffRow | null>(null)
  if (row !== last) {
    setLast(row)
    if (row) {
      setKind(row.rule?.kind ?? 'per_visit')
      setAmount(row.rule ? String(row.rule.amount) : '')
      setBonusKind(row.rule?.bonusKind ?? 'none')
      setBonus(row.rule?.bonusAmount ? String(row.rule.bonusAmount) : '')
    }
  }
  const submit = async () => {
    if (!row) return
    setBusy(true)
    try {
      await save({
        clinicianId: row.clinicianId,
        kind,
        amount: kind === 'none' ? undefined : numberOrUndefined(amount),
        bonusKind: kind === 'salary' && bonusKind !== 'none' ? bonusKind : undefined,
        bonusAmount: kind === 'salary' && bonusKind !== 'none' ? numberOrUndefined(bonus) : undefined,
      })
      playSound('success')
      toast.success('Pay saved')
      onClose()
    } catch (err) {
      toast.error(errorText(err, 'Could not save.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <FormDrawer open={row !== null} onClose={onClose} title={`How ${row?.name ?? 'they'} are paid`} submitLabel="Save" onSubmit={submit} busy={busy}>
      <Field label="Paid">
        <ChoiceChips
          label="Paid"
          value={kind}
          options={[
            { value: 'per_visit', label: 'Per visit' },
            { value: 'percent', label: 'A share' },
            { value: 'salary', label: 'Salary' },
            { value: 'none', label: 'Not set' },
          ]}
          onChange={setKind}
        />
      </Field>
      {kind !== 'none' && (
        <Field
          label={kind === 'per_visit' ? 'Naira for each attended visit' : kind === 'percent' ? 'Percent of what their visits bring in' : 'Naira a month'}
          hint={kind === 'percent' ? 'A visit brings in its HMO bill, its share of a package, its invoice, or your price for the service.' : undefined}
        >
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} />
        </Field>
      )}
      {kind === 'salary' && (
        <>
          <Field label="Plus (optional)">
            <ChoiceChips
              label="Plus"
              value={bonusKind}
              options={[
                { value: 'none', label: 'Nothing' },
                { value: 'per_visit', label: 'Per visit' },
                { value: 'percent', label: 'A share' },
              ]}
              onChange={setBonusKind}
            />
          </Field>
          {bonusKind !== 'none' && (
            <Field label={bonusKind === 'per_visit' ? 'Naira for each visit' : 'Percent'}>
              <Input inputMode="decimal" value={bonus} onChange={(e) => setBonus(e.target.value)} className={inputClass} />
            </Field>
          )}
        </>
      )}
    </FormDrawer>
  )
}

function MarkPaidDrawer({ row, month, onClose }: { row: StaffRow | null; month: string; onClose: () => void }) {
  const mark = useMutation(markPaidRef)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('Bank transfer')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState<StaffRow | null>(null)
  if (row !== last) {
    setLast(row)
    if (row) {
      setAmount(String(row.dueNaira))
      setNote('')
    }
  }
  const submit = async () => {
    if (!row) return
    setBusy(true)
    try {
      await mark({ clinicianId: row.clinicianId, month, amountNaira: numberOrUndefined(amount) ?? 0, visits: row.visits, method, note: note || undefined })
      playSound('paid')
      toast.success(`${row.name} marked paid for ${monthLabel(month)}`)
      onClose()
    } catch (err) {
      toast.error(errorText(err, 'Could not save.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <FormDrawer open={row !== null} onClose={onClose} title={`Pay ${row?.name ?? ''}`} description={`${monthLabel(month)} · ${row?.visits ?? 0} visits`} submitLabel="Mark paid" onSubmit={submit} busy={busy}>
      <Field label="Amount paid (₦)" hint={row ? `Worked out: ${formatNaira(row.dueNaira)}. Change it if you paid a different amount.` : undefined}>
        <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} />
      </Field>
      <Field label="How">
        <select value={method} onChange={(e) => setMethod(e.target.value)} className={selectClass}>
          {['Bank transfer', 'Cash', 'Payroll'].map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </Field>
      <Field label="Note (optional)">
        <Input value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
      </Field>
    </FormDrawer>
  )
}

function ExpenseDrawer({ expense, categories, month, onClose }: { expense: Expense | 'new' | null; categories: string[]; month: string; onClose: () => void }) {
  const save = useMutation(saveExpenseRef)
  const editing = expense && expense !== 'new' ? expense : null
  const [form, setForm] = useState({ date: '', category: 'Rent', amount: '', paidTo: '', note: '', monthly: false })
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState<typeof expense>(null)
  if (expense !== last) {
    setLast(expense)
    if (expense) {
      const today = msToDateInput(Date.now())
      setForm({
        date: editing ? msToDateInput(editing.spentAt) : today.startsWith(month) ? today : `${month}-01`,
        category: editing?.category ?? categories[0] ?? 'Other',
        amount: editing ? String(editing.amountNaira) : '',
        paidTo: editing?.paidTo ?? '',
        note: editing?.note ?? '',
        monthly: editing?.monthly ?? false,
      })
    }
  }
  const submit = async () => {
    const spentAt = dateInputToMs(form.date)
    if (!spentAt) return toast.error('Pick the day it was paid')
    setBusy(true)
    try {
      await save({
        expenseId: editing?._id,
        spentAt,
        category: form.category,
        amountNaira: numberOrUndefined(form.amount) ?? 0,
        paidTo: form.paidTo || undefined,
        note: form.note || undefined,
        monthly: form.monthly,
      })
      playSound('success')
      toast.success(editing ? 'Expense saved' : 'Expense added')
      onClose()
    } catch (err) {
      toast.error(errorText(err, 'Could not save.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <FormDrawer
      open={expense !== null}
      onClose={onClose}
      title={editing ? 'Edit expense' : 'Add an expense'}
      submitLabel={editing ? 'Save' : 'Add expense'}
      onSubmit={submit}
      busy={busy}
      disabled={!(numberOrUndefined(form.amount) ?? 0)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category">
          <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={selectClass}>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field label="Amount (₦)">
          <Input inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Paid on">
          <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Paid to (optional)">
          <Input value={form.paidTo} onChange={(e) => setForm({ ...form, paidTo: e.target.value })} className={inputClass} />
        </Field>
      </div>
      <Field label="Note (optional)">
        <Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={inputClass} />
      </Field>
      <label className="flex items-start gap-2 text-sm text-pt-ink">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-pt-ink" checked={form.monthly} onChange={(e) => setForm({ ...form, monthly: e.target.checked })} />
        <span>
          Every month
          <span className="block text-xs text-pt-muted">Added again at the start of each month (rent, internet, salaries you don&apos;t track per clinician).</span>
        </span>
      </label>
    </FormDrawer>
  )
}
