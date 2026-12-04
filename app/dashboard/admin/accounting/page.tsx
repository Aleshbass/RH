'use client'

import { useState } from 'react'
import { useAction, useConvex, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { toast } from 'sonner'
import { Download, Loader2 } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { AdminPage, PageHeader, Panel, StatusBadge } from '@/components/admin/ui'
import { downloadCsv } from '@/components/clinic/formKit'

type Journal = {
  month: string
  rows: { date: string; type: string; document: string; for: string; relationship: string; description: string; amount: number; reference: string; channel: string }[]
  totals: { payments: number; refunds: number; payouts: number }
  capped: boolean
} | null
type Vat = {
  year: number
  months: { month: string; vatableNaira: number; vatIncludedNaira: number; healthNaira: number; otherNaira: number }[]
  rate: number
  vatableTypes: string[]
  healthTypes: string[]
}
type Recon = {
  settlements: { id: number; status: string; date: string | null; totalNaira: number; feesNaira: number; paidOutNaira: number }[]
  settledCount: number
  noReceipt: { reference: string; amountNaira: number; settlementId: number }[]
  amountDiffers: { reference: string; settledNaira: number; receiptNaira: number; receipt: string }[]
  notSettled: { reference: string; amountNaira: number; receipt: string; paidAt: number }[]
}

// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
const journalRef = makeFunctionReference<'query', { month: string }, Journal>('financeReports:journal')
const vatRef = makeFunctionReference<'query', { year: number }, Vat>('financeReports:vatSummary')
const reconRef = makeFunctionReference<'action', { from: string; to: string }, Recon>('finance:reconcileSettlements')

const naira = (n: number) => `₦${n.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`
const thisMonth = () => new Date(Date.now() + 3600_000).toISOString().slice(0, 7)

/**
 * Accounting: the month's journal for the books, a VAT starting point for the accountant, and a
 * check that what Paystack settled to the bank matches our receipts.
 */
export default function AdminAccountingPage() {
  const convex = useConvex()
  const [month, setMonth] = useState(thisMonth())
  const [year, setYear] = useState(new Date().getFullYear())
  const vat = useQuery(vatRef, { year })
  const reconcile = useAction(reconRef)
  const [busy, setBusy] = useState<string | null>(null)
  const [range, setRange] = useState({ from: `${thisMonth()}-01`, to: new Date().toISOString().slice(0, 10) })
  const [recon, setRecon] = useState<Recon | null>(null)

  const downloadJournal = async () => {
    setBusy('journal')
    try {
      const j = await convex.query(journalRef, { month })
      if (!j || j.rows.length === 0) return toast.message('Nothing in that month.')
      downloadCsv(
        `rehabify-journal-${month}.csv`,
        ['Date', 'Type', 'Document', 'For', 'Relationship', 'Description', 'Amount (NGN)', 'Reference', 'Channel'],
        j.rows.map((r) => [r.date, r.type, r.document, r.for, r.relationship, r.description, r.amount, r.reference, r.channel])
      )
      toast.success(`Payments ${naira(j.totals.payments)} · refunds ${naira(j.totals.refunds)} · payouts ${naira(j.totals.payouts)}`)
    } catch (err) {
      toast.error((err as { data?: string })?.data ?? 'Could not prepare the journal.')
    } finally {
      setBusy(null)
    }
  }

  const runRecon = async () => {
    setBusy('recon')
    try {
      setRecon(await reconcile(range))
    } catch (err) {
      toast.error((err as { data?: string })?.data ?? 'Could not check with Paystack.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <AdminPage>
      <PageHeader eyebrow="Finance" title="Accounting" description="Exports for the books, a VAT starting point, and a check of Paystack's settlements against our receipts." />

      <Panel title="Monthly journal" description="Every payment and refund (with its receipt number) and every payout sent, for a spreadsheet or your accounting software.">
        <div className="flex flex-wrap items-center gap-2 px-5 pb-5 sm:px-6">
          <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="h-9 w-44" />
          <Button size="sm" className="h-9" disabled={busy === 'journal'} onClick={() => void downloadJournal()}>
            {busy === 'journal' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
            Download CSV
          </Button>
        </div>
      </Panel>

      <Panel
        title={`VAT ${year}`}
        description={`A starting point for your accountant: VAT included in the price at ${(vat?.rate ?? 0.075) * 100}% on Rehabify's own services, health care shown apart as exempt. They confirm each line.`}
        actions={
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="h-9 rounded-xl border border-black/10 bg-white px-3 text-sm dark:border-white/10 dark:bg-white/[0.04]">
            {[0, 1, 2].map((i) => {
              const y = new Date().getFullYear() - i
              return (
                <option key={y} value={y}>
                  {y}
                </option>
              )
            })}
          </select>
        }
      >
        {vat === undefined ? (
          <Skeleton className="m-5 h-40 rounded-xl" />
        ) : (
          <div className="overflow-x-auto px-5 pb-5 sm:px-6">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-neutral-500">
                  <th className="py-1 text-left font-medium">Month</th>
                  <th className="py-1 text-right font-medium" title={vat.vatableTypes.join(', ')}>Own services</th>
                  <th className="py-1 text-right font-medium">VAT in it</th>
                  <th className="py-1 text-right font-medium" title={vat.healthTypes.join(', ')}>Health care (exempt)</th>
                  <th className="py-1 text-right font-medium">Other</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                {vat.months.map((m) => (
                  <tr key={m.month}>
                    <td className="py-1.5">{m.month}</td>
                    <td className="py-1.5 text-right tabular-nums">{naira(m.vatableNaira)}</td>
                    <td className="py-1.5 text-right font-semibold tabular-nums">{naira(m.vatIncludedNaira)}</td>
                    <td className="py-1.5 text-right tabular-nums">{naira(m.healthNaira)}</td>
                    <td className="py-1.5 text-right tabular-nums">{naira(m.otherNaira)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-xs text-neutral-500">
              Own services: {vat.vatableTypes.join(', ')}. Health care: {vat.healthTypes.join(', ')}. Other (e.g. patient plans) for the accountant to classify.
              Money clinics and physios collected themselves isn’t included.
            </p>
            <Button
              size="sm"
              variant="outline"
              className="mt-3 h-9"
              onClick={() =>
                downloadCsv(
                  `rehabify-vat-${vat.year}.csv`,
                  ['Month', 'Own services (NGN)', 'VAT included (NGN)', 'Health care exempt (NGN)', 'Other (NGN)'],
                  vat.months.map((m) => [m.month, m.vatableNaira, m.vatIncludedNaira, m.healthNaira, m.otherNaira])
                )
              }
            >
              <Download className="mr-1.5 h-4 w-4" /> CSV
            </Button>
          </div>
        )}
      </Panel>

      <Panel title="Paystack settlements" description="What Paystack paid into the bank, matched payment by payment against our receipts. Up to two months at a time.">
        <div className="flex flex-wrap items-center gap-2 px-5 pb-4 sm:px-6">
          <Input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} className="h-9 w-44" />
          <span className="text-sm text-neutral-500">to</span>
          <Input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} className="h-9 w-44" />
          <Button size="sm" className="h-9" disabled={busy === 'recon'} onClick={() => void runRecon()}>
            {busy === 'recon' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Check with Paystack
          </Button>
        </div>
        {recon && (
          <div className="space-y-4 px-5 pb-5 text-sm sm:px-6">
            <p>
              {recon.settlements.length} settlement{recon.settlements.length === 1 ? '' : 's'}, {recon.settledCount} payments.{' '}
              {recon.noReceipt.length === 0 && recon.amountDiffers.length === 0 ? (
                <StatusBadge tone="green">Every settled payment has a matching receipt</StatusBadge>
              ) : (
                <StatusBadge tone="red">{recon.noReceipt.length + recon.amountDiffers.length} to look into</StatusBadge>
              )}
            </p>
            <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              {recon.settlements.map((s) => (
                <li key={s.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                  <span>
                    {s.date ? s.date.slice(0, 10) : '–'} · {s.status}
                  </span>
                  <span className="tabular-nums">
                    {naira(s.totalNaira)} collected · {naira(s.feesNaira)} fees · <strong>{naira(s.paidOutNaira)}</strong> to the bank
                  </span>
                </li>
              ))}
            </ul>
            {recon.noReceipt.length > 0 && (
              <div>
                <p className="font-semibold">Settled by Paystack, but no receipt here</p>
                <ul className="text-xs text-neutral-600 dark:text-neutral-300">
                  {recon.noReceipt.map((r) => (
                    <li key={r.reference}>
                      {r.reference} · {naira(r.amountNaira)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {recon.amountDiffers.length > 0 && (
              <div>
                <p className="font-semibold">Amounts differ</p>
                <ul className="text-xs text-neutral-600 dark:text-neutral-300">
                  {recon.amountDiffers.map((r) => (
                    <li key={r.reference}>
                      {r.receipt} ({r.reference}): Paystack {naira(r.settledNaira)}, receipt {naira(r.receiptNaira)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {recon.notSettled.length > 0 && (
              <div>
                <p className="font-semibold">Receipts not in these settlements yet</p>
                <p className="text-xs text-neutral-500">Usually settled a day or two later; check again with a later end date.</p>
                <ul className="text-xs text-neutral-600 dark:text-neutral-300">
                  {recon.notSettled.slice(0, 50).map((r) => (
                    <li key={r.reference}>
                      {r.receipt} · {r.reference} · {naira(r.amountNaira)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Panel>
    </AdminPage>
  )
}
