import type { Metadata } from 'next'
import { Portfolio } from '@/components/learn/portfolio/Portfolio'

export const metadata: Metadata = {
  title: 'My portfolio — Rehabify Learn',
  robots: { index: false, follow: false },
}

export default function LearnPortfolioPage() {
  return <Portfolio />
}
