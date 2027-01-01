import type { Metadata } from 'next'
import { JourneyPage } from '@/components/learn/journey/JourneyPage'

export const metadata: Metadata = {
  title: 'Patient journey — Rehabify Learn',
  description: 'Look after one patient from the injury to their recovery.',
  robots: { index: false, follow: false },
}

export default async function LearnJourneyPage({ params }: { params: Promise<{ id: string }> }) {
  return <JourneyPage id={(await params).id} />
}
