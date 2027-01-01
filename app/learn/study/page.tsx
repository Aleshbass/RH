import type { Metadata } from 'next'
import { StudyHome } from '@/components/learn/study/StudyHome'

export const metadata: Metadata = {
  title: 'Study',
  description: 'Your notes, and every way to study them.',
  robots: { index: false, follow: false },
}

export default function LearnStudyPage() {
  return <StudyHome />
}
