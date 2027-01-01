import type { Metadata } from 'next'
import { StudyHome } from '@/components/learn/study/StudyHome'

export const metadata: Metadata = {
  title: 'Study plan — Rehabify Learn',
  description: 'Tell us when your exam is and get a short plan for each day.',
  robots: { index: false, follow: false },
}

export default function LearnStudyPage() {
  return <StudyHome />
}
