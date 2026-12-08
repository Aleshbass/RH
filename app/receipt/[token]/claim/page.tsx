import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { makeFunctionReference } from 'convex/server'
import { getConvexClient } from '@/lib/convex-client'
import { PrintButton } from '../PrintButton'
import { ClaimFields } from './ClaimFields'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'HMO claim statement | Rehabify',
  robots: { index: false, follow: false },
}

type Claim = {
  receipt: { number: string; name: string | null; email: string | null; description: string; lines: { label: string; amountKobo: number }[]; totalKobo: number; reference: string | null; paidAt: number }
  serviceDate: number | null
  service: string | null
  clinician: { name: string; licenceNumber: string | null; board: string | null } | null
  facility: { name: string; address: string | null } | null
}

// A plain reference: the generated `api` type is at TypeScript's depth limit (TS2589)
const claimRef = makeFunctionReference<'query', { token: string }, Claim | null>('payments:claimByToken')

const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: kobo % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
const date = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' })

/**
 * A statement for claiming a paid visit back from an HMO (owner, 8 Dec 2026: patients pay, then
 * claim). Filled from the receipt; the patient adds their HMO details, then prints or saves it as a
 * PDF to send with the receipt.
 */
export default async function ClaimStatementPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  let claim: Claim | null = null
  try {
    claim = await getConvexClient().query(claimRef, { token })
  } catch {
    claim = null
  }
  if (!claim) notFound()
  const r = claim.receipt
  const row = (label: string, value: string | null | undefined) => (
    <div>
      <dt className="text-rh-ink/50">{label}</dt>
      <dd className="mt-0.5 font-medium">{value || '—'}</dd>
    </div>
  )

  return (
    <main className="min-h-screen bg-rh-canvas px-4 py-10 text-rh-ink print:bg-white print:p-0 sm:py-16">
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex items-center justify-between gap-3 print:hidden">
          <Link href={`/receipt/${token}`} className="text-sm font-semibold underline underline-offset-4">
            Back to the receipt
          </Link>
          <PrintButton />
        </div>
        <article className="space-y-8 rounded-[1.75rem] bg-white p-6 sm:p-10 print:rounded-none print:p-0">
          <header className="flex items-start justify-between gap-4">
            <Image src="/logos/MainRehabify.svg" alt="Rehabify" width={132} height={36} className="h-9 w-auto" />
            <div className="text-right">
              <h1 className="text-xl font-bold tracking-tight">Statement for an insurance claim</h1>
              <p className="mt-0.5 text-sm text-rh-ink/60">Receipt {r.number}</p>
            </div>
          </header>

          <section>
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-rh-ink/50">Patient and cover</h2>
            <dl className="mb-4 grid gap-4 text-sm sm:grid-cols-2">
              {row('Patient', r.name)}
              {row('Email', r.email)}
            </dl>
            <ClaimFields />
          </section>

          <section>
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-rh-ink/50">Treatment</h2>
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              {row('Date of visit', claim.serviceDate ? date(claim.serviceDate) : null)}
              {row('Service', claim.service)}
              {row('Physiotherapist', claim.clinician?.name)}
              {row('Licence', claim.clinician?.licenceNumber ? `${claim.clinician.board ? `${claim.clinician.board} ` : ''}${claim.clinician.licenceNumber}` : null)}
              {row('Facility', claim.facility?.name ?? 'Rehabify Health (home visit or video)')}
              {row('Address', claim.facility?.address ?? null)}
            </dl>
          </section>

          <section>
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-rh-ink/50">Payment</h2>
            <table className="w-full border-collapse text-sm">
              <tbody>
                {r.lines.map((line, i) => (
                  <tr key={i} className="border-b border-rh-ink/10">
                    <td className="py-2">{line.label}</td>
                    <td className="py-2 text-right tabular-nums">{naira(line.amountKobo)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="py-2 font-semibold">Total paid</td>
                  <td className="py-2 text-right font-semibold tabular-nums">{naira(r.totalKobo)}</td>
                </tr>
              </tbody>
            </table>
            <dl className="mt-3 grid gap-4 text-sm sm:grid-cols-2">
              {row('Paid on', date(r.paidAt))}
              {row('Payment reference', r.reference)}
            </dl>
          </section>

          <footer className="space-y-2 border-t border-rh-ink/10 pt-6 text-xs text-rh-ink/60">
            <p>
              Issued by Rehabify Limited (RC 6989173) from its records of this visit and payment. The amount above was paid by the patient.
            </p>
            <p>Send this statement with the receipt to your HMO. Your HMO decides what it pays back.</p>
          </footer>
        </article>
      </div>
    </main>
  )
}
