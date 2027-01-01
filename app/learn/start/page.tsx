import type { Metadata } from 'next'
import { StartFlow } from '@/components/learn/start/StartFlow'

export const metadata: Metadata = {
  title: 'Start studying on Rehabify Learn',
  description: 'Answer a few questions and get your first week of physiotherapy study, free.',
}

export default function LearnStartPage() {
  return <StartFlow />
}
