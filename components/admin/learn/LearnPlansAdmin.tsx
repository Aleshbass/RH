'use client'

/** Admin › Learn › Plans: who has a plan, what came in this month, and payments that need a look. */

import { useQuery } from 'convex/react'
import { AdminPage } from '@/components/admin/ui'
import { EmptyState, PageHeader, Panel, StatTile } from '@/components/admin/kit'
import { plansApi, type AdminPlans } from '@/components/learn/plans/plansApi'
import { LEARN_PLANS, naira } from '@/lib/learn/plans'

const when = (ms: number) => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' })
const PROBLEM: Record<string, string> = {
  amount_mismatch: 'Paid less than the price, so the plan hasn’t started',
  currency_mismatch: 'Paid in another currency, so the plan hasn’t started',
  account_closed: 'The account was closed',
}

function Rows({ rows }: { rows: AdminPlans['recent'] }) {
  return (
    <ul className="divide-y divide-black/5 dark:divide-white/10">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-3.5 text-sm">
          <span className="min-w-0">
            <span className="block font-semibold text-neutral-900 dark:text-white">{r.name}</span>
            <span className="block text-neutral-500 dark:text-neutral-400">
              {LEARN_PLANS[r.plan].name}
              {r.byLink ? ', paid by someone else' : ''}
              {r.problem ? `. ${PROBLEM[r.problem] ?? r.problem}` : ''}
            </span>
          </span>
          <span className="text-right">
            <span className="block font-semibold tabular-nums text-neutral-900 dark:text-white">{naira(r.paidKobo)}</span>
            <span className="block text-neutral-500 dark:text-neutral-400">{when(r.at)}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

export function LearnPlansAdmin() {
  const data = useQuery(plansApi.admin, {})
  return (
    <AdminPage>
      <PageHeader title="Learn plans" description="Pro, Starter and the exam pass. Each is paid once and ends by itself." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Paid this month" value={data ? naira(data.monthKobo) : '…'} hint={data ? `${data.monthCount} ${data.monthCount === 1 ? 'payment' : 'payments'}, ${data.byLink} by someone else` : undefined} />
        {(data?.active ?? []).map((a) => (
          <StatTile key={a.plan} label={`${LEARN_PLANS[a.plan].name} now`} value={a.count} />
        ))}
      </div>
      {data && data.review.length > 0 && (
        <Panel title="Needs a look" description="Money arrived but the plan didn’t start. Refund it in Paystack, or sort it out with the person.">
          <Rows rows={data.review} />
        </Panel>
      )}
      <Panel title="Payments">{data && (data.recent.length ? <Rows rows={data.recent} /> : <EmptyState title="No payments yet" description="They show here as soon as Paystack confirms them." />)}</Panel>
    </AdminPage>
  )
}
