'use client'

import { useEffect, useState } from 'react'
import { useConvex } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Download, Loader2, Printer } from '@/components/icons'
import { downloadCsv } from '@/components/clinic/formKit'
import { ReportPrintPortal } from '@/components/reports/ReportPrintPortal'

type Statement = {
  year: number
  name: string
  totals: { rehabify: number; own: number }
  monthly: { month: string; rehabify: number; own: number }[]
  rows: { date: string; source: string; description: string; patient: string; amount: number; currency: string; reference: string }[]
}

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const statementRef = makeFunctionReference<'query', { year: number }, Statement | null>('physioEarnings:yearStatement')

const money = (n: number) => `₦${n.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`

/**
 * Earnings › Year statement: everything paid to the physio in a year (Rehabify payouts and their
 * own patients' invoices), as a spreadsheet or a printed one-page summary for tax.
 */
export function EarningsStatement() {
  const convex = useConvex()
  const thisYear = new Date().getFullYear()
  const [year, setYear] = useState(thisYear)
  const [busy, setBusy] = useState<'csv' | 'print' | null>(null)
  const [printing, setPrinting] = useState<Statement | null>(null)

  useEffect(() => {
    if (!printing) return
    const t = setTimeout(() => {
      window.print()
      setPrinting(null)
    }, 300)
    return () => clearTimeout(t)
  }, [printing])

  const load = async (kind: 'csv' | 'print') => {
    setBusy(kind)
    try {
      const s = await convex.query(statementRef, { year })
      if (!s) return
      if (kind === 'csv') {
        if (s.rows.length === 0) return toast.message(`Nothing was paid to you in ${year}.`)
        downloadCsv(
          `rehabify-earnings-${year}.csv`,
          ['Date', 'From', 'What for', 'Patient', 'Amount', 'Currency', 'Reference'],
          s.rows.map((r) => [r.date, r.source, r.description, r.patient, r.amount, r.currency, r.reference])
        )
      } else {
        setPrinting(s)
      }
    } catch {
      toast.error('Could not prepare your statement. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="h-9 rounded-xl border border-pt-line bg-pt-surface px-3 text-sm text-pt-ink" aria-label="Year">
        {[thisYear, thisYear - 1, thisYear - 2].map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
      <Button size="sm" variant="outline" className="h-9 rounded-xl" disabled={busy !== null} onClick={() => void load('csv')}>
        {busy === 'csv' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
        Spreadsheet
      </Button>
      <Button size="sm" variant="outline" className="h-9 rounded-xl" disabled={busy !== null} onClick={() => void load('print')}>
        {busy === 'print' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Printer className="mr-1.5 h-4 w-4" />}
        Year summary
      </Button>
      {printing && (
        <ReportPrintPortal>
          <div style={{ fontFamily: 'Arial, Helvetica, sans-serif', color: '#111', fontSize: 12 }}>
            <p style={{ fontSize: 11, color: '#555', margin: 0 }}>Rehabify Health · earnings statement</p>
            <h1 style={{ fontSize: 20, fontWeight: 700, margin: '4px 0' }}>
              {printing.name}: {printing.year}
            </h1>
            <p style={{ margin: '0 0 12px' }}>
              Paid by Rehabify: <strong>{money(printing.totals.rehabify)}</strong> · Paid by your own patients:{' '}
              <strong>{money(printing.totals.own)}</strong> · Total: <strong>{money(printing.totals.rehabify + printing.totals.own)}</strong>
            </p>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  {['Month', 'From Rehabify', 'From own patients', 'Total'].map((h) => (
                    <th key={h} style={{ textAlign: h === 'Month' ? 'left' : 'right', borderBottom: '1px solid #999', padding: '4px 6px' }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {printing.monthly.map((m) => (
                  <tr key={m.month}>
                    <td style={{ padding: '3px 6px', borderBottom: '1px solid #eee' }}>{m.month}</td>
                    <td style={{ padding: '3px 6px', borderBottom: '1px solid #eee', textAlign: 'right' }}>{money(m.rehabify)}</td>
                    <td style={{ padding: '3px 6px', borderBottom: '1px solid #eee', textAlign: 'right' }}>{money(m.own)}</td>
                    <td style={{ padding: '3px 6px', borderBottom: '1px solid #eee', textAlign: 'right' }}>{money(m.rehabify + m.own)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p style={{ marginTop: 12, fontSize: 11, color: '#555' }}>
              Amounts are what reached you, by the day paid. Own patients&apos; payments outside Nigeria are in your own currency. Clinic
              invoices are the clinic&apos;s income and aren&apos;t included. This statement is for your records; it isn&apos;t tax advice.
            </p>
          </div>
        </ReportPrintPortal>
      )}
    </div>
  )
}
