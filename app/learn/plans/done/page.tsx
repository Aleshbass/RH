import { Suspense } from 'react'
import type { Metadata } from 'next'
import { PaidPage } from '@/components/learn/plans/PlansPage'

export const metadata: Metadata = { title: 'Your payment — Rehabify Learn', robots: { index: false, follow: false } }

// Paystack returns here with ?reference=…; the payment is checked with Paystack in Convex
export default function LearnPlanDonePage() {
  return (
    <Suspense>
      <PaidPage />
    </Suspense>
  )
}
