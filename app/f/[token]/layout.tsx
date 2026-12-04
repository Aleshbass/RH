import type { Metadata } from 'next'

// A patient's form link is private: never indexed, no link preview of its contents
export const metadata: Metadata = {
  title: 'Patient form',
  robots: { index: false, follow: false },
}

export default function PatientFormLayout({ children }: { children: React.ReactNode }) {
  return children
}
