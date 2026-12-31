'use client'

import { useQuery } from 'convex/react'
import { useAuth } from '@clerk/nextjs'
import { api } from '@/convex/_generated/api'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import PendingApprovalPage from '@/components/dashboard/shared/PendingApprovalPage'
import { RehabifySplash } from '@/components/brand/RehabifyLoader'

interface DashboardAuthGuardProps {
  children: React.ReactNode
  /** Shown while the account loads or redirects; defaults to a plain spinner. */
  loadingFallback?: React.ReactNode
}

// A brand-new Clerk account gets its Convex record from SyncUserWithConvex a moment after sign-up
const NEW_ACCOUNT_SYNC_WAIT_MS = 10_000

export default function DashboardAuthGuard({ children, loadingFallback }: DashboardAuthGuardProps) {
  const router = useRouter()
  const { isSignedIn } = useAuth()
  const currentUser = useQuery(api.users.getMyUser)
  const approvalStatus = useQuery(
    api.accountApproval.getStatus,
    currentUser ? { userId: currentUser._id } : "skip"
  )
  const [isRedirecting, setIsRedirecting] = useState(false)
  const [syncWaitOver, setSyncWaitOver] = useState(false)

  useEffect(() => {
    if (currentUser !== null || !isSignedIn) return
    const t = setTimeout(() => setSyncWaitOver(true), NEW_ACCOUNT_SYNC_WAIT_MS)
    return () => clearTimeout(t)
  }, [currentUser, isSignedIn])

  useEffect(() => {
    // Wait for user data to load
    if (currentUser === undefined) return
    if (isRedirecting) return

    // Signed in but the record isn't there yet: wait for the sync instead of flashing /sign-in
    if (!currentUser && isSignedIn && !syncWaitOver) return

    // If no user found, check for pending invite first
    if (!currentUser) {
      // Check if there's a pending patient invitation
      const pendingInvite = typeof window !== 'undefined' ? localStorage.getItem('rehabify_pending_invite') : null
      if (pendingInvite) {
        // User is authenticated but not in Convex yet - redirect to invitation to complete onboarding
        setIsRedirecting(true)
        router.replace(`/patient-invite/${pendingInvite}`)
        return
      }
      // No pending invite, redirect to sign-in (will handle the case properly)
      setIsRedirecting(true)
      router.replace('/sign-in')
      return
    }

    // If user hasn't selected a role yet, but they already have a profile, route to their dashboard
    if (!currentUser.role) {
      if (currentUser.patientProfileId) {
        setIsRedirecting(true)
        router.replace('/dashboard/patient')
        return
      }
      if (currentUser.physiotherapistProfileId) {
        setIsRedirecting(true)
        router.replace('/dashboard/physiotherapist')
        return
      }
      if (currentUser.clinicOwnerProfileId) {
        setIsRedirecting(true)
        router.replace('/dashboard/clinic')
        return
      }
      // No role and no profile: go to role selection
      setIsRedirecting(true)
      router.replace('/role-selection')
      return
    }

    // Clinic team members work in their clinic's dashboard. Front-desk staff never use the other
    // dashboards; clinicians do once they've finished physio onboarding and been approved.
    const isClinicTeam =
      Boolean(currentUser.clinicId) && (currentUser.role === 'clinic_staff' || currentUser.role === 'physiotherapist')
    if (currentUser.role === 'clinic_staff' || (isClinicTeam && !currentUser.onboarded)) {
      setIsRedirecting(true)
      router.replace('/dashboard/clinic')
      return
    }
    if (isClinicTeam && approvalStatus !== undefined && approvalStatus?.status !== 'approved') {
      setIsRedirecting(true)
      router.replace('/dashboard/clinic')
      return
    }

    // Physiotherapists who have applied belong in their own portal, which shows the
    // under-review, declined and finish-setup states itself
    // (and a clinic's physio in My practice, whose clinic doesn't show on their account there)
    const inOwnPractice = currentUser.ownPractice?.status === 'on'
    if (currentUser.role === 'physiotherapist' && (currentUser.onboarded || currentUser.onboardingSkipped || inOwnPractice)) {
      setIsRedirecting(true)
      router.replace('/dashboard/physiotherapist')
      return
    }

    // If user hasn't completed onboarding AND hasn't skipped, redirect to appropriate onboarding flow
    if (!currentUser.onboarded && !currentUser.onboardingSkipped) {
      setIsRedirecting(true)
      switch (currentUser.role) {
        case 'physiotherapist':
          router.replace('/physiotherapist')
          break
        case 'clinic_owner':
          router.replace('/clinic-owner')
          break
        case 'patient':
          // Patients typically complete onboarding via invitation. If a patient profile exists, allow dashboard access.
          if (currentUser.patientProfileId) {
            router.replace('/dashboard/patient')
          } else {
            // Check if there's a pending invitation in localStorage
            const pendingInvite = typeof window !== 'undefined' ? localStorage.getItem('rehabify_pending_invite') : null
            if (pendingInvite) {
              router.replace(`/patient-invite/${pendingInvite}`)
            } else {
              router.replace('/role-selection')
            }
          }
          break
        default:
          router.replace('/role-selection')
      }
      return
    }

    // For roles that require approval (physiotherapist, clinic_owner), check approval status
    if (currentUser.role === 'physiotherapist' || currentUser.role === 'clinic_owner') {
      // If approval status is still loading, wait
      if (approvalStatus === undefined) return

      // If no approval status exists, user needs to submit for review
      if (!approvalStatus) {
        // This should not happen if onboarding flow is working correctly
        // But we'll handle it gracefully
        console.warn('User completed onboarding but no approval status found')
        return
      }

      // If approval is declined, show pending approval page with decline reason
      if (approvalStatus.status === 'declined') {
        // Don't redirect, show pending approval page instead
        return
      }

      // If approval is still pending, show pending approval page
      if (approvalStatus.status === 'pending_review') {
        // Don't redirect, show pending approval page instead
        return
      }

      // If approved, we allow access to the dashboard layout.
      // Specific dashboard redirection (e.g. /dashboard -> /dashboard/physiotherapist)
      // is handled by app/dashboard/page.tsx
    }

    // Admin and patient roles don't require approval, allow access
    // Approved physiotherapists and clinic owners also reach here
  }, [currentUser, approvalStatus, router, isRedirecting, isSignedIn, syncWaitOver])

  // Show loading state while checking authentication or redirecting
  if (isRedirecting || currentUser === undefined || (currentUser === null && isSignedIn && !syncWaitOver) ||
    (currentUser?.role === 'physiotherapist' || currentUser?.role === 'clinic_owner') && approvalStatus === undefined) {
    if (loadingFallback) return <>{loadingFallback}</>
    return (
      // The first screen after the phone's launch screen when the app opens: the Rehabify splash
      <RehabifySplash message={isRedirecting ? 'One moment…' : 'Opening your dashboard…'} />
    )
  }

  // If user needs approval and status is pending or declined, show pending approval page
  if (currentUser &&
    (currentUser.role === 'physiotherapist' || currentUser.role === 'clinic_owner') &&
    approvalStatus &&
    (approvalStatus.status === 'pending_review' || approvalStatus.status === 'declined')) {
    return (
      <PendingApprovalPage
        userRole={currentUser.role}
        approvalStatus={approvalStatus.status}
        declineReason={approvalStatus.comments}
      />
    )
  }

  // All checks passed, render dashboard
  return <>{children}</>
}
