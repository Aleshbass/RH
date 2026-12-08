import type { Metadata } from 'next'
import { SchoolDashboard } from '@/components/learn/schools/SchoolDashboard'

export const metadata: Metadata = {
  title: 'School dashboard — Rehabify Learn',
  robots: { index: false, follow: false },
}

export default async function LearnSchoolPage({ params }: { params: Promise<{ schoolId: string }> }) {
  const { schoolId } = await params
  return <SchoolDashboard schoolId={schoolId} />
}
