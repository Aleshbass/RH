import type { Metadata } from 'next'
import { AnatomyExplorer } from '@/components/learn/anatomy/AnatomyExplorer'

export const metadata: Metadata = {
  title: '3D anatomy: hip to foot — Rehabify Learn',
  description: 'Turn, peel and spread a 3D leg, see why each part matters in clinic, then test yourself.',
  robots: { index: false, follow: false },
}

export default function LearnAnatomyPage() {
  return <AnatomyExplorer />
}
