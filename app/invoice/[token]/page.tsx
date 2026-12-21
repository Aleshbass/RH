import type { Metadata } from 'next'
import { InvoiceView } from './InvoiceView'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Invoice | Rehabify',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

/** A patient's invoice from the private link the care team sent (convex/patientInvoices.ts). */
export default async function InvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  return <InvoiceView token={token} />
}
