import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AnatomyExplorer } from '@/components/learn/anatomy/AnatomyExplorer'

export const metadata: Metadata = {
  title: '3D anatomy — Rehabify Learn',
  description: 'Turn, peel and spread the body in 3D, see why each part matters in clinic, then test yourself.',
  robots: { index: false, follow: false },
}

export default function LearnAnatomyPage() {
  // useSearchParams needs a boundary
  return (
    <Suspense fallback={null}>
      <AnatomyExplorer />
    </Suspense>
  )
}
