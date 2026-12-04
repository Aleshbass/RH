import { NextResponse } from 'next/server'
import { auth, clerkClient } from '@clerk/nextjs/server'
import { makeFunctionReference } from 'convex/server'
import { getConvexClient } from '@/lib/convex-client'
import { convexServerSecret } from '@/lib/convex-server-secret'

/**
 * Asks Clerk whether the signed-in person has two-step sign-in on, and records it in Convex
 * (adminSecurity.recordTwoFactor), so admin checks can require it. Called by the admin console
 * when it opens and after setting it up. Only ever about the caller's own account.
 */
export const dynamic = 'force-dynamic'

const recordRef = makeFunctionReference<'mutation', { serverSecret: string; clerkId: string; enabled: boolean }, { recorded: boolean }>(
  'adminSecurity:recordTwoFactor'
)

export async function POST() {
  const { userId } = await auth()
  if (!userId) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  try {
    const user = await (await clerkClient()).users.getUser(userId)
    const enabled = Boolean(user.twoFactorEnabled)
    await getConvexClient().mutation(recordRef, { serverSecret: convexServerSecret(), clerkId: userId, enabled })
    return NextResponse.json({ twoFactorEnabled: enabled })
  } catch {
    return NextResponse.json({ error: 'Could not check two-step sign-in' }, { status: 503 })
  }
}
