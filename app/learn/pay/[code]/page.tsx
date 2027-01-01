import { Suspense } from 'react'
import type { Metadata } from 'next'
import { PayPage } from '@/components/learn/plans/PlansPage'

export const metadata: Metadata = {
  title: 'Pay for a student’s plan — Rehabify Learn',
  description: 'Flashcards, practice tests, podcasts and a tutor, from their own physiotherapy notes.',
  robots: { index: false, follow: false },
  // The link is private to the student
  referrer: 'no-referrer',
}

export default async function LearnPayPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  return (
    <Suspense>
      <PayPage code={code} />
    </Suspense>
  )
}
