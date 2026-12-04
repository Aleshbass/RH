'use client'

import Link from 'next/link'
import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import type { Id } from '@/convex/_generated/dataModel'
import { BadgeCheck } from '@/components/icons'

type Certificate = { code: string; title: string; cohort: string | null; issuedAt: number }

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const certificatesRef = makeFunctionReference<'query', { physiotherapistId: Id<'users'> }, Certificate[]>('learn:getPublicCertificates')

/** Rehabify Learn certificates on a physio's public profile, each linked to its public check. */
export function LearnCertificates({ physiotherapistId, className }: { physiotherapistId: Id<'users'>; className?: string }) {
  const rows = useQuery(certificatesRef, { physiotherapistId })
  if (!rows || rows.length === 0) return null
  return (
    <ul className={className ?? 'flex flex-wrap gap-2'}>
      {rows.map((c) => (
        <li key={c.code}>
          <Link
            href={`/learn/verify/${c.code}`}
            className="inline-flex items-center gap-1.5 rounded-full bg-rh-canvas px-3 py-1 text-xs font-medium text-rh-ink hover:underline"
            title={`Certificate ${c.code}${c.cohort ? `, ${c.cohort}` : ''}: check it`}
          >
            <BadgeCheck className="h-3.5 w-3.5" />
            {c.title} certificate
          </Link>
        </li>
      ))}
    </ul>
  )
}
