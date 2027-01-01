import type { Metadata } from 'next'
import { Suspense } from 'react'
import { SetSpace } from '@/components/learn/study/SetSpace'

export const metadata: Metadata = {
  title: 'Study set — Rehabify Learn',
  robots: { index: false, follow: false },
}

export default function Page() {
  // useSearchParams needs a boundary
  return (
    <Suspense fallback={null}>
      <SetSpace />
    </Suspense>
  )
}
