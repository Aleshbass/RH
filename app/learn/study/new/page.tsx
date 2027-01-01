import type { Metadata } from 'next'
import { Suspense } from 'react'
import { MakeSet } from '@/components/learn/study/MakeSet'

export const metadata: Metadata = {
  title: 'Your own notes — Rehabify Learn',
  robots: { index: false, follow: false },
}

export default function Page() {
  // useSearchParams needs a boundary
  return (
    <Suspense fallback={null}>
      <MakeSet />
    </Suspense>
  )
}
