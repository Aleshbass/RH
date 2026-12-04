'use client'

import { useState } from 'react'
import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { Download, Search } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, Panel } from '@/components/admin/ui'
import { downloadCsv } from '@/components/clinic/formKit'

type Row = { id: string; at: number; actor: string; action: string; raw: string; target: string; summary: string }

// Plain reference: the generated `api` type is at TypeScript's depth limit (TS2589)
const actionsRef = makeFunctionReference<'query', { limit?: number; sinceMs?: number; search?: string }, { rows: Row[]; hasMore: boolean }>(
  'adminAudit:listAdminActions'
)

/**
 * Activity › Admin actions: what each admin did (approvals, refunds, payouts, prices and fees,
 * plans, licences, reviews, account actions), newest first (convex/adminAudit.ts). Full admins.
 */
export function AdminActionsPanel() {
  const [limit, setLimit] = useState(100)
  const [search, setSearch] = useState('')
  const [applied, setApplied] = useState('')
  const data = useQuery(actionsRef, { limit, search: applied || undefined })

  return (
    <Panel
      title="Admin actions"
      description="Who approved, refunded, paid out or changed prices and settings. Only kept when the change went through."
      actions={
        <Button
          size="sm"
          variant="outline"
          className="h-9"
          disabled={!data || data.rows.length === 0}
          onClick={() =>
            data &&
            downloadCsv(
              `rehabify-admin-actions-${new Date().toISOString().slice(0, 10)}.csv`,
              ['When', 'Admin', 'Action', 'Function', 'Target', 'Details'],
              data.rows.map((r) => [format(r.at, 'yyyy-MM-dd HH:mm'), r.actor, r.action, r.raw, r.target, r.summary])
            )
          }
        >
          <Download className="mr-1.5 h-4 w-4" /> CSV
        </Button>
      }
    >
      <form
        className="flex gap-2 px-5 pb-3 sm:px-6"
        onSubmit={(e) => {
          e.preventDefault()
          setApplied(search)
        }}
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by admin, action or id" className="h-9 pl-9" />
        </div>
        <Button size="sm" type="submit" variant="outline" className="h-9">
          Search
        </Button>
      </form>
      {data === undefined ? (
        <div className="space-y-2 px-5 pb-5 sm:px-6">
          <Skeleton className="h-12 rounded-xl" />
          <Skeleton className="h-12 rounded-xl" />
        </div>
      ) : data.rows.length === 0 ? (
        <EmptyState icon={<Search />} title="No admin actions yet" description="Approvals, refunds, payouts and price changes show here from now on." />
      ) : (
        <>
          <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {data.rows.map((r) => (
              <li key={r.id} className="px-5 py-3 text-sm sm:px-6">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-semibold">{r.action}</span>
                  <span className="text-neutral-500">by {r.actor}</span>
                  <span className="ml-auto text-xs tabular-nums text-neutral-500">{format(r.at, 'd MMM yyyy, HH:mm')}</span>
                </div>
                {(r.target || r.summary) && <p className="mt-0.5 break-words text-xs text-neutral-500">{[r.target, r.summary].filter(Boolean).join(' · ')}</p>}
              </li>
            ))}
          </ul>
          {data.hasMore && limit < 1000 && (
            <div className="px-5 py-3 sm:px-6">
              <Button size="sm" variant="ghost" onClick={() => setLimit((n) => Math.min(1000, n + 200))}>
                Load more
              </Button>
            </div>
          )}
        </>
      )}
    </Panel>
  )
}
