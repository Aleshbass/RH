import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/seo/utils'

// Metadata only: the page is a client component and cannot export it.
export const metadata: Metadata = pageMetadata({
  title: 'Physiotherapy clinics in Nigeria',
  description:
    'Physiotherapy clinics on Rehabify Health. See their services, opening hours and team, and request a visit online without an account.',
  path: '/clinics',
})

export default function ClinicsLayout({ children }: { children: React.ReactNode }) {
  return children
}
