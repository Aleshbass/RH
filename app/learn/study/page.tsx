import type { Metadata } from 'next'
import { Suspense } from 'react'
import { StudyHome } from '@/components/learn/study/StudyHome'

export const metadata: Metadata = {
  title: 'My notes',
  description: 'Your notes, and every way to study them.',
  robots: { index: false, follow: false },
}

export default function LearnStudyPage() {
  // useSearchParams needs a boundary
  return (
    <Suspense fallback={null}>
      <StudyHome />
    </Suspense>
  )
}
