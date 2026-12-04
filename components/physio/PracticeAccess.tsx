'use client'

import type { ReactNode } from 'react'
import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { ClinicAccessProvider, SoloPracticeAccessProvider } from '@/components/clinic/ClinicAccessContext'

export type MyPractice = {
  kind: 'clinic' | 'solo'
  name: string
  logoUrl: string | null
  phone: string | null
  email: string | null
  address: string | null
  isAdmin: boolean
}

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
export const myPracticeRef = makeFunctionReference<'query', Record<string, never>, MyPractice | null>('practice:getMyPractice')

export function useMyPractice() {
  return useQuery(myPracticeRef, {})
}

/**
 * Lets the clinic tools' panels (forms, letters, packages, HMO, missed visits) work in the physio
 * portal: a clinic's clinician gets their clinic's access and role, an independent physio gets
 * their own practice with every page.
 */
export function PracticeAccess({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  const practice = useMyPractice()
  if (practice === undefined) return <>{fallback}</>
  if (practice === null) return null
  if (practice.kind === 'clinic') return <ClinicAccessProvider>{children}</ClinicAccessProvider>
  return (
    <SoloPracticeAccessProvider name={practice.name} logoUrl={practice.logoUrl}>
      {children}
    </SoloPracticeAccessProvider>
  )
}
