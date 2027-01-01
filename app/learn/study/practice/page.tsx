import type { Metadata } from 'next'
import { Suspense } from 'react'
import { PracticePage } from '@/components/learn/study/PracticePage'

export const metadata: Metadata = {
  title: 'Practice — Rehabify Learn',
  robots: { index: false, follow: false },
}

export default function Page() {
  // useSearchParams needs a boundary
  return (
    <Suspense fallback={null}>
      <PracticePage />
    </Suspense>
  )
}
