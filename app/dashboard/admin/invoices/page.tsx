'use client'

/**
 * Admin › Finance › Patient invoices (owner, 21 Dec 2026): every invoice the care team sent to a
 * patient or family, what's owed, overdue and collected, and Rehabify's bank account for transfers.
 * Invoices are made from a patient's record (All patients › patient › Invoices). Finance shows IDs,
 * not names: open a row to see the patient.
 */

import { useMemo, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Download, Landmark, ReceiptText } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  AdminPage,
  EmptyState,
  FilterChips,
  PageHeader,
  Panel,
  StatTile,
  StatusBadge,
  downloadCsv,
  inputClass,
  primaryButtonClass,
  softButtonClass,
  tableWrapClass,
} from '@/components/admin/ui'
import { PatientSheet } from '@/components/admin/patients/PatientSheet'
import { errorMessage } from '@/components/partners/portal/shared'
import { STATUS_LABEL, STATUS_TONE, invoiceApi, type BankDetails } from '@/components/admin/invoices/invoiceApi'
import { nairaText } from '@/lib/invoices/invoiceMath'
import { cn } from '@/lib/utils'

type Filter = 'all' | 'unpaid' | 'overdue' | 'paid' | 'draft' | 'void'

export default function PatientInvoicesPage() {
  const data = useQuery(invoiceApi.listInvoices, {})
  const [filter, setFilter] = useState<Filter>('unpaid')
  const [search, setSearch] = useState('')
  const [openPatient, setOpenPatient] = useState<string | null>(null)

  const rows = useMemo(() => {
    if (!data) return []
    const term = search.trim().toUpperCase().replace(/\s+/g, '')
    return data.rows.filter((r) => {
      const statusOk =
        filter === 'all' ||
        (filter === 'unpaid' && (r.status === 'sent' || r.status === 'part_paid' || r.status === 'overdue')) ||
        r.status === filter
      if (!statusOk) return false
      if (!term) return true
      return [r.number, r.patientRef, r.physioRef].some((v) => v?.replace(/-/g, '').includes(term.replace(/-/g, '')))
    })
  }, [data, filter, search])

  const count = (f: Filter) =>
    data?.rows.filter((r) =>
      f === 'all' ? true : f === 'unpaid' ? r.status === 'sent' || r.status === 'part_paid' || r.status === 'overdue' : r.status === f
    ).length

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Finance"
        title="Patient invoices"
        description="Invoices the care team sent to patients and families. Paid in full, each becomes Paid sessions their physio books with no payment step. Make one from a patient’s record."
        actions={
          data && data.rows.length > 0 ? (
            <Button
              variant="outline"
              className={cn(softButtonClass, 'h-9')}
              onClick={() =>
                downloadCsv(
                  `rehabify-patient-invoices-${format(new Date(), 'yyyy-MM-dd')}`,
                  data.rows.map((r) => ({
                    invoice: r.number,
                    patient: r.patientRef ?? '',
                    physio: r.physioRef ?? '',
                    status: STATUS_LABEL[r.status],
                    total: r.totalKobo / 100,
                    paid: r.paidKobo / 100,
                    balance: r.balanceKobo / 100,
                    created: new Date(r.createdAt).toISOString(),
                    due: new Date(r.dueAt).toISOString(),
                    paidAt: r.paidAt ? new Date(r.paidAt).toISOString() : '',
                  }))
                )
              }
            >
              <Download className="mr-1.5 h-4 w-4" /> Export CSV
            </Button>
          ) : undefined
        }
      />

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Owed to Rehabify" value={data ? nairaText(data.outstandingKobo) : '—'} hint="Sent and not yet paid" icon={ReceiptText} />
        <StatTile
          label="Overdue"
          value={data ? nairaText(data.overdueKobo) : '—'}
          hint={data ? `${data.overdueCount} invoice${data.overdueCount === 1 ? '' : 's'} past the due date` : undefined}
          tone={data && data.overdueCount > 0 ? 'attention' : 'default'}
        />
        <StatTile label="Collected" value={data ? nairaText(data.collected30dKobo) : '—'} hint="Last 30 days, online and recorded" />
        <StatTile label="Drafts" value={data ? data.drafts : '—'} hint="Made but not sent" />
      </div>

      <div className="mt-6">
        <BankPanel bank={data?.bank ?? null} loading={data === undefined} />
      </div>

      <Panel className="mt-6" title="Invoices" bodyClassName="p-0">
        <div className="flex flex-col gap-3 px-5 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <FilterChips<Filter>
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'unpaid', label: 'Unpaid', count: count('unpaid') },
              { value: 'overdue', label: 'Overdue', count: count('overdue') },
              { value: 'paid', label: 'Paid', count: count('paid') },
              { value: 'draft', label: 'Drafts', count: count('draft') },
              { value: 'void', label: 'Cancelled', count: count('void') },
              { value: 'all', label: 'All', count: count('all') },
            ]}
          />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="RH-INV, RH-P or RH-C ID" className={cn(inputClass, 'h-9 sm:w-64')} />
        </div>
        {data === undefined ? (
          <div className="space-y-2 px-5 pb-5">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10 w-full rounded-xl" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="px-5 pb-6">
            <EmptyState
              icon={<ReceiptText />}
              title={data.rows.length ? 'Nothing here' : 'No invoices yet'}
              description={data.rows.length ? 'Try another filter.' : 'Open a patient (All patients) and use Invoices › New invoice.'}
            />
          </div>
        ) : (
          <div className={tableWrapClass}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b">
                  <th className="px-5 py-2.5 text-left">Invoice</th>
                  <th className="px-3 py-2.5 text-left">Patient</th>
                  <th className="hidden px-3 py-2.5 text-left md:table-cell">Physio</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-3 py-2.5 text-right">Owed</th>
                  <th className="hidden px-3 py-2.5 text-left sm:table-cell">Due</th>
                  <th className="px-5 py-2.5 text-left">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="cursor-pointer border-b transition-colors" onClick={() => setOpenPatient(r.patientId)}>
                    <td className="px-5 py-3 font-medium text-rh-ink dark:text-white">{r.number}</td>
                    <td className="px-3 py-3 text-neutral-600 dark:text-neutral-300">{r.patientRef ?? '—'}</td>
                    <td className="hidden px-3 py-3 text-neutral-600 dark:text-neutral-300 md:table-cell">{r.physioRef ?? '—'}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{nairaText(r.totalKobo)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{r.status === 'void' ? '—' : nairaText(r.balanceKobo)}</td>
                    <td className="hidden whitespace-nowrap px-3 py-3 text-neutral-500 sm:table-cell">{format(r.dueAt, 'd MMM yyyy')}</td>
                    <td className="px-5 py-3">
                      <div className="flex flex-wrap gap-1">
                        <StatusBadge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</StatusBadge>
                        {(r.paidAfterVoid || r.overpaidKobo > 0) && <StatusBadge tone="red">Refund due</StatusBadge>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data?.capped && <p className="px-5 pb-4 text-xs text-neutral-500">Showing the newest 400 invoices.</p>}
      </Panel>

      <PatientSheet patientId={openPatient} onClose={() => setOpenPatient(null)} />
    </AdminPage>
  )
}

function BankPanel({ bank, loading }: { bank: BankDetails | null; loading: boolean }) {
  const save = useMutation(invoiceApi.saveBankDetails)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<BankDetails>({ bankName: '', accountName: '', accountNumber: '' })
  const [saving, setSaving] = useState(false)
  if (loading) return <Skeleton className="h-24 w-full rounded-2xl" />

  const start = () => {
    setForm(bank ?? { bankName: '', accountName: 'Rehabify Health', accountNumber: '' })
    setEditing(true)
  }
  const submit = async () => {
    setSaving(true)
    try {
      await save(form)
      toast.success('Bank details saved. Every invoice now shows them.')
      setEditing(false)
    } catch (error) {
      toast.error(errorMessage(error, 'Couldn’t save them. Please try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Panel
      title="Bank account for transfers"
      description="Shown on every invoice, with the invoice number to use as the transfer description. Online payments go through Paystack as usual."
      actions={
        !editing ? (
          <Button variant="outline" className={cn(softButtonClass, 'h-9')} onClick={start}>
            {bank ? 'Change' : 'Add bank details'}
          </Button>
        ) : undefined
      }
    >
      {editing ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Input value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} placeholder="Bank (e.g. Moniepoint)" className={cn(inputClass, 'h-10')} />
          <Input value={form.accountName} onChange={(e) => setForm({ ...form, accountName: e.target.value })} placeholder="Account name" className={cn(inputClass, 'h-10')} />
          <Input
            inputMode="numeric"
            value={form.accountNumber}
            onChange={(e) => setForm({ ...form, accountNumber: e.target.value.replace(/\D/g, '').slice(0, 10) })}
            placeholder="10-digit account number"
            className={cn(inputClass, 'h-10')}
          />
          <div className="flex gap-2 sm:col-span-3">
            <Button onClick={() => void submit()} disabled={saving} className={cn(primaryButtonClass, 'h-9')}>
              Save
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)} className="h-9">
              Cancel
            </Button>
          </div>
        </div>
      ) : bank ? (
        <p className="flex items-center gap-2 text-sm text-rh-ink dark:text-white">
          <Landmark className="h-4 w-4 text-neutral-400" />
          {bank.bankName} · {bank.accountName} · {bank.accountNumber}
        </p>
      ) : (
        <p className="text-sm text-[#b4690e] dark:text-amber-300">
          Not set yet: invoices offer online payment only until you add Rehabify&apos;s account.
        </p>
      )}
    </Panel>
  )
}
