import type { Metadata } from 'next'
import { TeachingFeed } from '@/components/learn/social/TeachingFeed'

export const metadata: Metadata = {
  title: 'Learn from each other — Rehabify Learn',
  description: 'Physiotherapy students and physios teaching what they know, reviewed by the Rehabify team.',
}

export default function LearnTeachPage() {
  return <TeachingFeed />
}
