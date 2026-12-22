'use client'

/**
 * The invoice as a document: what "Download PDF" opens (billing.generateInvoicePDF), printable or
 * saved as a PDF. Same layout as Rehabify receipts (app/receipt/[token]): the logo and the
 * "Invoice" heading on one row, who it's from and who it's for, the sessions, the totals.
 * Only the invoice's patient, provider, clinic owner or an admin can open it (signed in).
 */

import { Suspense, useEffect, useRef } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useParams, useSearchParams } from 'next/navigation'
import { useConvexAuth, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import type { Id } from '@/convex/_generated/dataModel'
import { Printer } from '@/components/icons'
import { RehabifyLoader } from '@/components/brand/RehabifyLoader'

interface InvoiceItem {
  description: string
  quantity: number
  unitPrice: number
}
interface InvoiceData {
  _id: string
  invoiceNumber: string | number
  status: string
  isOverdue: boolean
  currency: string
  items: InvoiceItem[]
  subtotalAmount: number
  discountAmount?: number
  platformFeeAmount: number
  processingFeeAmount?: number
  totalAmount: number
  clinicName?: string
  providerName?: string
  clinicAddress?: string
  clinicPhone?: string
  patientName?: string
  patientEmail?: string
  patientPhone?: string
  issueDate: number
  dueDate: number
  paymentDate?: number
  notes?: string
}

// By name: the generated api types sit at TypeScript's depth limit
const shareableInvoice = makeFunctionReference<'query', { invoiceId: Id<'invoices'> }, InvoiceData | null>('billing:getShareableInvoice')

const money = (kobo: number, currency = 'NGN') =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency, minimumFractionDigits: kobo % 100 ? 2 : 0 }).format(kobo / 100)

const day = (t: number) =>
  Number.isFinite(t) ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'long', year: 'numeric' }).format(t) : '—'

function Centered({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-rh-canvas px-4 text-rh-ink">
      <div className="max-w-sm rounded-[1.75rem] bg-white p-8 text-center">
        <Image src="/logos/MainRehabify.svg" alt="Rehabify" width={132} height={36} className="mx-auto h-9 w-auto" />
        <h1 className="mt-6 text-lg font-semibold">{title}</h1>
        <p className="mt-2 text-sm text-rh-ink/70">{body}</p>
        {action && <div className="mt-6">{action}</div>}
      </div>
    </main>
  )
}

function SharedInvoice({ invoiceId }: { invoiceId: Id<'invoices'> }) {
  const searchParams = useSearchParams()
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth()
  const invoice = useQuery(shareableInvoice, isAuthenticated ? { invoiceId } : 'skip')
  const printed = useRef(false)

  // "Download PDF" opens this page with ?download=pdf: open the print dialog (Save as PDF) once it's shown
  useEffect(() => {
    if (!invoice || printed.current || searchParams?.get('download') !== 'pdf') return
    printed.current = true
    const t = setTimeout(() => window.print(), 600)
    return () => clearTimeout(t)
  }, [invoice, searchParams])

  if (!authLoading && !isAuthenticated) {
    return (
      <Centered
        title="Sign in to view this invoice"
        body="Invoices are only visible to the patient and their care provider."
        action={
          <Link
            href={`/sign-in?redirect_url=${encodeURIComponent(`/invoices/shared/${invoiceId}`)}`}
            className="inline-flex h-10 items-center rounded-full bg-rh-ink px-5 text-sm font-semibold text-white hover:bg-rh-ink/90"
          >
            Sign in
          </Link>
        }
      />
    )
  }
  if (invoice === undefined) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-rh-canvas">
        <RehabifyLoader size={64} label="Loading invoice" />
      </main>
    )
  }
  if (invoice === null) {
    return <Centered title="Invoice not found" body="It may have been removed, or it isn’t shared with your account." />
  }

  const paid = invoice.status === 'paid'
  const cancelled = invoice.status === 'void' || invoice.status === 'cancelled'
  const overdue = invoice.isOverdue && !paid && !cancelled
  const statusText = paid ? 'Paid' : cancelled ? 'Cancelled' : overdue ? 'Overdue' : invoice.status === 'partial_payment' ? 'Part paid' : 'Due'
  const statusClass = paid
    ? 'bg-rh-honeydew text-[#047857]'
    : overdue
      ? 'bg-rh-blush text-[#be123c]'
      : cancelled
        ? 'bg-neutral-100 text-neutral-600'
        : 'bg-rh-peach text-[#b4690e]'
  const from = invoice.providerName ?? invoice.clinicName ?? 'Your physiotherapist'
  const linesTotal = invoice.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
  const sessions = invoice.items.reduce((sum, item) => sum + item.quantity, 0)
  const fee = invoice.processingFeeAmount ?? 0

  return (
    <main className="min-h-screen bg-rh-canvas px-4 py-10 text-rh-ink print:bg-white print:p-0 sm:py-16">
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex flex-wrap justify-end gap-2 print:hidden">
          {!paid && !cancelled && (
            <Link
              href={`/dashboard/patient/invoices/${invoice._id}`}
              className="inline-flex h-10 items-center rounded-full bg-rh-lime px-4 text-sm font-semibold text-rh-ink hover:brightness-95"
            >
              Pay now
            </Link>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-rh-ink px-4 text-sm font-semibold text-white hover:bg-rh-ink/90"
          >
            <Printer className="h-4 w-4" />
            Print or save as PDF
          </button>
        </div>

        <article className="rounded-[1.75rem] bg-white p-6 sm:p-10 print:rounded-none print:p-0">
          {/* The logo and the heading on one row, top-aligned */}
          <header className="flex items-start justify-between gap-6 border-b border-rh-ink/10 pb-6">
            <Image src="/logos/MainRehabify.svg" alt="Rehabify" width={132} height={36} className="h-9 w-auto shrink-0" priority />
            <div className="text-right">
              <h1 className="text-2xl font-bold leading-none tracking-tight">Invoice</h1>
              <p className="mt-1.5 font-mono text-sm text-rh-ink/60">#{invoice.invoiceNumber}</p>
              <span className={`mt-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusClass}`}>{statusText}</span>
            </div>
          </header>

          <dl className="mt-6 grid grid-cols-1 gap-5 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-rh-ink/50">From</dt>
              <dd className="mt-1 font-medium">{from}</dd>
              {invoice.clinicAddress && <dd className="text-rh-ink/60">{invoice.clinicAddress}</dd>}
              {invoice.clinicPhone && <dd className="text-rh-ink/60">{invoice.clinicPhone}</dd>}
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-rh-ink/50">Bill to</dt>
              <dd className="mt-1 font-medium">{invoice.patientName ?? 'Patient'}</dd>
              {invoice.patientEmail && <dd className="break-all text-rh-ink/60">{invoice.patientEmail}</dd>}
            </div>
            <div className="sm:text-right">
              <dt className="text-xs font-medium uppercase tracking-wide text-rh-ink/50">Issued</dt>
              <dd className="mt-1 font-medium">{day(invoice.issueDate)}</dd>
              <dt className="mt-2 text-xs font-medium uppercase tracking-wide text-rh-ink/50">{paid ? 'Paid' : 'Due'}</dt>
              <dd className={`mt-1 font-medium ${overdue ? 'text-[#be123c]' : ''}`}>{day(paid && invoice.paymentDate ? invoice.paymentDate : invoice.dueDate)}</dd>
            </div>
          </dl>

          <table className="mt-8 w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-rh-ink/10 text-left text-xs uppercase tracking-wide text-rh-ink/50">
                <th className="pb-2 font-medium">Service</th>
                <th className="pb-2 text-right font-medium">Sessions</th>
                <th className="pb-2 text-right font-medium">Each</th>
                <th className="pb-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {invoice.items.map((item, i) => (
                <tr key={i} className="border-b border-rh-ink/5">
                  <td className="py-3 pr-3">{item.description}</td>
                  <td className="py-3 text-right tabular-nums">{item.quantity}</td>
                  <td className="py-3 text-right tabular-nums">{money(item.unitPrice, invoice.currency)}</td>
                  <td className="py-3 text-right tabular-nums">{money(item.unitPrice * item.quantity, invoice.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="ml-auto mt-4 w-full max-w-xs space-y-1.5 text-sm">
            <div className="flex justify-between text-rh-ink/70">
              <span>{sessions > 1 ? `${sessions} sessions` : 'Subtotal'}</span>
              <span className="tabular-nums">{money(linesTotal, invoice.currency)}</span>
            </div>
            {(invoice.discountAmount ?? 0) > 0 && (
              <div className="flex justify-between text-rh-ink/70">
                <span>Discount</span>
                <span className="tabular-nums">−{money(invoice.discountAmount ?? 0, invoice.currency)}</span>
              </div>
            )}
            {fee > 0 && (
              <div className="flex justify-between text-rh-ink/70">
                <span>Card and transfer fee</span>
                <span className="tabular-nums">{money(fee, invoice.currency)}</span>
              </div>
            )}
            <div className="flex justify-between border-t-2 border-rh-ink pt-2 text-base font-bold">
              <span>{paid ? 'Total paid' : 'Total due'}</span>
              <span className="tabular-nums">{money(invoice.totalAmount, invoice.currency)}</span>
            </div>
          </div>

          {invoice.notes && <p className="mt-8 whitespace-pre-line rounded-2xl bg-rh-canvas px-4 py-3 text-sm text-rh-ink/80 print:bg-transparent print:px-0">{invoice.notes}</p>}

          <footer className="mt-10 border-t border-rh-ink/10 pt-5 text-xs leading-5 text-rh-ink/50">
            <p>Issued by {from} through Rehabify.</p>
            <p>Rehabify Limited · RC 6989173 · Okeoffa, Babasale, Oje, Ibadan, Oyo State, Nigeria</p>
            <p>Questions about this invoice? Contact {from}, or support@physioaroundme.com quoting #{invoice.invoiceNumber}.</p>
          </footer>
        </article>
      </div>
    </main>
  )
}

export default function SharedInvoicePage() {
  const params = useParams()
  const invoiceId = params?.invoiceId as Id<'invoices'> | undefined
  if (!invoiceId) return <Centered title="This invoice link doesn’t work" body="Check the link, or contact support@physioaroundme.com." />
  return (
    <Suspense fallback={null}>
      <SharedInvoice invoiceId={invoiceId} />
    </Suspense>
  )
}
