'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Copy, WhatsApp } from '@/components/icons'
import { Panel } from '@/components/patient/ui'

type Invite = {
  code: string | null
  friendDiscountNaira: number
  referrerRewardNaira: number
  rewards: { code: string; naira: number; expiresAt: number | null }[]
} | null

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const inviteRef = makeFunctionReference<'query', Record<string, never>, Invite>('promoCodes:myInvite')
const createRef = makeFunctionReference<'mutation', Record<string, never>, { code: string }>('promoCodes:createMyInviteCode')

/**
 * Invite a friend (promoCodes.ts): they get money off their first Rehabify visit with your code,
 * and you get a reward code when they've paid. Hidden while the programme is off.
 */
export function InviteFriendCard() {
  const invite = useQuery(inviteRef, {})
  const create = useMutation(createRef)
  const [busy, setBusy] = useState(false)
  if (!invite) return null
  const naira = (n: number) => `₦${n.toLocaleString('en-NG')}`
  const message = invite.code
    ? `I use Rehabify for physiotherapy. Use my code ${invite.code} for ${naira(invite.friendDiscountNaira)} off your first visit: https://physioaroundme.com`
    : ''

  return (
    <Panel title="Invite a friend" description={`They get ${naira(invite.friendDiscountNaira)} off their first visit; you get ${naira(invite.referrerRewardNaira)} off your next one when they’ve paid.`}>
      {invite.code ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-xl bg-pt-sunken px-3 py-2 font-mono text-base font-semibold tracking-wider text-pt-ink">{invite.code}</span>
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              await navigator.clipboard.writeText(invite.code!)
              toast.success('Code copied')
            }}
          >
            <Copy className="mr-1.5 h-4 w-4" /> Copy
          </Button>
          <Button asChild size="sm">
            <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">
              <WhatsApp className="mr-1.5 h-4 w-4" /> Share on WhatsApp
            </a>
          </Button>
        </div>
      ) : (
        <Button
          size="sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await create({})
            } catch {
              toast.error('Couldn’t make your code. Please try again.')
            } finally {
              setBusy(false)
            }
          }}
        >
          Get my invite code
        </Button>
      )}
      {invite.rewards.length > 0 && (
        <ul className="mt-4 space-y-1 text-sm">
          {invite.rewards.map((r) => (
            <li key={r.code} className="text-pt-ink">
              Your reward: <span className="font-mono font-semibold">{r.code}</span> for {naira(r.naira)} off
              {r.expiresAt ? `, until ${format(r.expiresAt, 'd MMM')}` : ''}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
