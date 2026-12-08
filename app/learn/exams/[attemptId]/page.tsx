import type { Metadata } from 'next'
import { ExamRunner } from '@/components/learn/exams/ExamRunner'

export const metadata: Metadata = {
  title: 'Exam — Rehabify Learn',
  robots: { index: false, follow: false },
}

export default async function LearnExamPage({ params }: { params: Promise<{ attemptId: string }> }) {
  const { attemptId } = await params
  return <ExamRunner attemptId={attemptId} />
}
