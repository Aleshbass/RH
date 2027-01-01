import type { Metadata } from 'next'
import { Suspense } from 'react'
import { CardSession } from '@/components/learn/study/CardSession'

export const metadata: Metadata = {
  title: 'Flashcards — Rehabify Learn',
  robots: { index: false, follow: false },
}

export default function LearnCardsPage() {
  // useSearchParams needs a boundary
  return (
    <Suspense fallback={null}>
      <CardSession />
    </Suspense>
  )
}
