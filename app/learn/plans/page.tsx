import type { Metadata } from 'next'
import { PlansPage } from '@/components/learn/plans/PlansPage'

export const metadata: Metadata = {
  title: 'Plans — Rehabify Learn',
  description: 'Turn more of your physiotherapy notes into flashcards, tests and podcasts. Pay once, nothing renews by itself.',
}

export default function LearnPlansPage() {
  return <PlansPage />
}
