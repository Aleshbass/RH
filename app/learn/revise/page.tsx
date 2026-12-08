import type { Metadata } from 'next'
import { RevisionHome } from '@/components/learn/exams/RevisionHome'

export const metadata: Metadata = {
  title: 'Revision — Rehabify Learn',
  description: 'Questions you missed come back on a schedule until you know them.',
  robots: { index: false, follow: false },
}

export default function LearnRevisePage() {
  return <RevisionHome />
}
