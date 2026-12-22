'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { useAction, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { CheckCircle2, Copy, CreditCard, Landmark, Loader2, Printer } from '@/components/icons'
import { nairaText, type InvoiceShownStatus } from '@/lib/invoices/invoiceMath'

type PublicInvoice = {
  number: string
  status: InvoiceShownStatus
  issuedAt: number
  dueAt: number
  billTo: { name: string; ref: string | null }
  physioName: string
  lines: { description: string; sessions: number; unitKobo: number; listUnitKobo: number; totalKobo: number }[]
  subtotalKobo: number
  discountKobo: number
  totalKobo: number
  paidKobo: number
  balanceKobo: number
  payments: { amountKobo: number; paidAt: number; method: string }[]
  note: string | null
  bank: { bankName: string; accountName: string; accountNumber: string } | null
  canPayOnline: boolean
} | null

const publicInvoice = makeFunctionReference<'query', { token: string }, PublicInvoice>('patientInvoices:publicInvoice')
const startPayment = makeFunctionReference<'action', { token: string }, { authorizationUrl: string }>('patientInvoices:startInvoicePayment')
const verifyPayment = makeFunctionReference<'action', { reference: string }, { status: string }>('patientInvoices:verifyInvoicePayment')

const day = (t: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'long', year: 'numeric' }).format(t)

export function InvoiceView({ token }: { token: string }) {
  const invoice = useQuery(publicInvoice, { token })
  const pay = useAction(startPayment)
  const verify = useAction(verifyPayment)
  const [paying, setPaying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [returning, setReturning] = useState<'checking' | 'pending' | 'failed' | null>(null)
  const checked = useRef(false)

  // Back from Paystack (?reference=…): confirm it now rather than wait for the webhook
  useEffect(() => {
    if (checked.current) return
    checked.current = true
    const params = new URLSearchParams(window.location.search)
    const reference = params.get('reference') ?? params.get('trxref')
    if (!reference) return
    setReturning('checking')
    verify({ reference })
      .then((r) => setReturning(r.status === 'paid' || r.status === 'part_paid' || r.status === 'void' ? null : r.status === 'failed' ? 'failed' : 'pending'))
      .catch(() => setReturning('pending'))
      .finally(() => window.history.replaceState(null, '', window.location.pathname))
  }, [verify])

  const startPay = async () => {
    setPaying(true)
    setError(null)
    try {
      const { authorizationUrl } = await pay({ token })
      window.location.assign(authorizationUrl)
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message.replace(/^.*ConvexError:\s*/, '').replace(/^\[.*?\]\s*/, '') : 'We couldn’t start the payment. Please try again.')
      setPaying(false)
    }
  }

  if (invoice === undefined) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-rh-canvas">
        <Loader2 className="h-6 w-6 animate-spin text-rh-ink/40" />
      </main>
    )
  }
  if (invoice === null) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-rh-canvas px-4 text-rh-ink">
        <div className="max-w-sm rounded-[1.75rem] bg-white p-8 text-center">
          <Image src="/logos/MainRehabify.svg" alt="Rehabify" width={132} height={36} className="mx-auto h-9 w-auto" />
          <h1 className="mt-6 text-lg font-semibold">This invoice link doesn’t work</h1>
          <p className="mt-2 text-sm text-rh-ink/70">
            It may have been cancelled or replaced. Ask the Rehabify care team for a new link: call 0806 152 5811 or email support@physioaroundme.com.
          </p>
        </div>
      </main>
    )
  }

  const paid = invoice.status === 'paid'
  const cancelled = invoice.status === 'void'
  const overdue = invoice.status === 'overdue'

  return (
    <main className="min-h-screen bg-rh-canvas px-4 py-10 text-rh-ink print:bg-white print:p-0 sm:py-16">
      <div className="mx-auto max-w-xl">
        <div className="mb-4 flex justify-end print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-rh-ink px-4 text-sm font-semibold text-white hover:bg-rh-ink/90"
          >
            <Printer className="h-4 w-4" />
            Print or save as PDF
          </button>
        </div>

        {returning === 'checking' && (
          <p className="mb-4 flex items-center gap-2 rounded-2xl bg-white px-4 py-3 text-sm print:hidden">
            <Loader2 className="h-4 w-4 animate-spin" /> Confirming your payment…
          </p>
        )}
        {returning === 'pending' && (
          <p className="mb-4 rounded-2xl bg-white px-4 py-3 text-sm print:hidden">
            Your payment is still being confirmed. This page updates by itself once it is: you don’t need to pay again.
          </p>
        )}
        {returning === 'failed' && (
          <p className="mb-4 rounded-2xl bg-rh-blush px-4 py-3 text-sm text-[#be123c] print:hidden">
            That payment didn’t go through, and you weren’t charged. You can try again below.
          </p>
        )}

        <article className="rounded-[1.75rem] bg-white p-6 sm:p-10 print:rounded-none print:p-0">
          {/* The logo and the heading on one row, top-aligned (same as the invoice document) */}
          <header className="flex items-start justify-between gap-6 border-b border-rh-ink/10 pb-6">
            <Image src="/logos/MainRehabify.svg" alt="Rehabify" width={132} height={36} className="h-9 w-auto shrink-0" priority />
            <div className="text-right">
              <h1 className="text-2xl font-bold leading-none tracking-tight">Invoice</h1>
              <p className="mt-1.5 font-mono text-sm text-rh-ink/60">{invoice.number}</p>
              <p
                className={`mt-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  paid ? 'bg-rh-honeydew text-[#047857]' : overdue ? 'bg-rh-blush text-[#be123c]' : cancelled ? 'bg-neutral-100 text-neutral-600' : 'bg-rh-peach text-[#b4690e]'
                }`}
              >
                {paid ? 'Paid' : cancelled ? 'Cancelled' : overdue ? 'Overdue' : invoice.status === 'part_paid' ? 'Part paid' : 'Due'}
              </p>
            </div>
          </header>

          <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-rh-ink/50">Bill to</dt>
              <dd className="mt-0.5 font-medium">{invoice.billTo.name}</dd>
              {invoice.billTo.ref && <dd className="font-mono text-xs text-rh-ink/60">{invoice.billTo.ref}</dd>}
            </div>
            <div>
              <dt className="text-rh-ink/50">Issued</dt>
              <dd className="mt-0.5 font-medium">{day(invoice.issuedAt)}</dd>
            </div>
            <div className="sm:text-right">
              <dt className="text-rh-ink/50">Due</dt>
              <dd className="mt-0.5 font-medium">{day(invoice.dueAt)}</dd>
            </div>
          </dl>

          <p className="mt-6 text-sm text-rh-ink/70">Physiotherapy with {invoice.physioName}, through Rehabify.</p>

          <table className="mt-4 w-full border-collapse text-sm">
            <thead>
              <tr className="text-left text-xs text-rh-ink/50">
                <th className="pb-2 font-medium">Service</th>
                <th className="pb-2 text-right font-medium">Sessions</th>
                <th className="pb-2 text-right font-medium">Each</th>
                <th className="pb-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {invoice.lines.map((line, i) => (
                <tr key={i} className="border-t border-rh-ink/10">
                  <td className="py-3 pr-2">{line.description}</td>
                  <td className="py-3 text-right tabular-nums">{line.sessions}</td>
                  <td className="py-3 text-right tabular-nums">
                    {nairaText(line.unitKobo)}
                    {line.unitKobo < line.listUnitKobo && <span className="block text-xs text-rh-ink/40 line-through">{nairaText(line.listUnitKobo)}</span>}
                  </td>
                  <td className="py-3 text-right tabular-nums">{nairaText(line.totalKobo)}</td>
                </tr>
              ))}
              {invoice.discountKobo > 0 && (
                <>
                  <tr className="border-t border-rh-ink/10">
                    <td colSpan={3} className="py-2 text-rh-ink/60">Subtotal</td>
                    <td className="py-2 text-right tabular-nums">{nairaText(invoice.subtotalKobo)}</td>
                  </tr>
                  <tr>
                    <td colSpan={3} className="py-2 text-rh-ink/60">Discount</td>
                    <td className="py-2 text-right tabular-nums">−{nairaText(invoice.discountKobo)}</td>
                  </tr>
                </>
              )}
              <tr className="border-t-2 border-rh-ink">
                <td colSpan={3} className="py-3 font-semibold">Total</td>
                <td className="py-3 text-right text-lg font-bold tabular-nums">{nairaText(invoice.totalKobo)}</td>
              </tr>
              {invoice.paidKobo > 0 && (
                <>
                  <tr>
                    <td colSpan={3} className="py-1 text-rh-ink/60">Paid</td>
                    <td className="py-1 text-right tabular-nums">−{nairaText(invoice.paidKobo)}</td>
                  </tr>
                  <tr>
                    <td colSpan={3} className="py-1 font-semibold">Still to pay</td>
                    <td className="py-1 text-right font-semibold tabular-nums">{nairaText(invoice.balanceKobo)}</td>
                  </tr>
                </>
              )}
            </tbody>
          </table>

          {invoice.note && <p className="mt-6 whitespace-pre-line rounded-2xl bg-rh-canvas px-4 py-3 text-sm text-rh-ink/80">{invoice.note}</p>}

          {paid ? (
            <div className="mt-8 flex items-start gap-3 rounded-2xl bg-rh-honeydew px-4 py-4 text-sm">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#047857]" />
              <p>
                <span className="font-semibold">Paid in full. Thank you.</span> Your receipt is on its way, and {invoice.physioName} will contact you to book your sessions.
              </p>
            </div>
          ) : cancelled ? (
            <p className="mt-8 rounded-2xl bg-rh-canvas px-4 py-3 text-sm text-rh-ink/70">This invoice was cancelled. Nothing is owed on it.</p>
          ) : (
            <section className="mt-8 space-y-4 print:hidden">
              {invoice.canPayOnline && (
                <div>
                  <button
                    type="button"
                    onClick={() => void startPay()}
                    disabled={paying}
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-rh-lime text-base font-semibold text-rh-ink transition hover:brightness-95 disabled:opacity-60"
                  >
                    {paying ? <Loader2 className="h-5 w-5 animate-spin" /> : <CreditCard className="h-5 w-5" />}
                    Pay {nairaText(invoice.balanceKobo)} now
                  </button>
                  <p className="mt-2 text-center text-xs text-rh-ink/50">Card, bank transfer or USSD, through Paystack.</p>
                  {error && <p className="mt-2 text-center text-sm text-[#be123c]">{error}</p>}
                </div>
              )}
              {invoice.bank && <BankTransfer bank={invoice.bank} number={invoice.number} amountKobo={invoice.balanceKobo} />}
            </section>
          )}
          {/* On paper the bank details still show, without the buttons */}
          {!paid && !cancelled && invoice.bank && (
            <p className="mt-6 hidden text-sm print:block">
              Pay by transfer to {invoice.bank.bankName}, {invoice.bank.accountName}, {invoice.bank.accountNumber}, with {invoice.number} as the description.
            </p>
          )}

          <footer className="mt-10 border-t border-rh-ink/10 pt-5 text-xs leading-5 text-rh-ink/50">
            <p>Rehabify Limited · RC 6989173 · Okeoffa, Babasale, Oje, Ibadan, Oyo State, Nigeria</p>
            <p>Medical services are exempt from VAT under the Nigeria Tax Act 2025.</p>
            <p>Questions? Call 0806 152 5811 or email support@physioaroundme.com, quoting {invoice.number}.</p>
          </footer>
        </article>
      </div>
    </main>
  )
}

function BankTransfer({ bank, number, amountKobo }: { bank: { bankName: string; accountName: string; accountNumber: string }; number: string; amountKobo: number }) {
  const [copied, setCopied] = useState<string | null>(null)
  const copy = (key: string, value: string) =>
    void navigator.clipboard.writeText(value).then(() => {
      setCopied(key)
      setTimeout(() => setCopied(null), 1500)
    })
  const row = (key: string, labelText: string, value: string) => (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <div>
        <p className="text-xs text-rh-ink/50">{labelText}</p>
        <p className="font-medium">{value}</p>
      </div>
      <button type="button" onClick={() => copy(key, value)} className="inline-flex items-center gap-1 text-xs font-semibold text-rh-ink/70 hover:text-rh-ink">
        <Copy className="h-3.5 w-3.5" /> {copied === key ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
  return (
    <div className="rounded-2xl border border-rh-ink/10 px-4 py-3 text-sm">
      <p className="flex items-center gap-2 font-semibold">
        <Landmark className="h-4 w-4" /> Or pay {nairaText(amountKobo)} by bank transfer
      </p>
      <div className="mt-2 divide-y divide-rh-ink/5">
        {row('bank', 'Bank', bank.bankName)}
        {row('name', 'Account name', bank.accountName)}
        {row('number', 'Account number', bank.accountNumber)}
        {row('ref', 'Description (so we can match it)', number)}
      </div>
      <p className="mt-2 text-xs text-rh-ink/50">We confirm transfers within one working day and send your receipt.</p>
    </div>
  )
}
