'use client'

/** Community's two halves: posts, and the live audio Spaces (owner, 2 Jan 2027: one place, not two menus). */

import Link from 'next/link'
import { useQuery } from 'convex/react'
import { cn } from '@/lib/utils'
import { COMMUNITY_PATH, SPACES_PATH, spacesApi } from './socialApi'

export function CommunityTabs({ at }: { at: 'posts' | 'spaces' }) {
  const live = Boolean(useQuery(spacesApi.list, {})?.live.length)
  const tab = (on: boolean) => cn('flex h-11 flex-1 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-semibold transition', on ? 'bg-rh-ink text-white' : 'text-rh-ink/65 hover:text-rh-ink')
  return (
    <nav aria-label="Community" className="mb-4 flex max-w-sm rounded-full bg-rh-ink/[0.06] p-1 sm:mb-6">
      <Link href={COMMUNITY_PATH} aria-current={at === 'posts' ? 'page' : undefined} className={tab(at === 'posts')}>
        Posts
      </Link>
      <Link href={SPACES_PATH} aria-current={at === 'spaces' ? 'page' : undefined} className={tab(at === 'spaces')}>
        Live Spaces {live && <span className="h-2 w-2 rounded-full bg-rh-lime" role="img" aria-label="One is live now" />}
      </Link>
    </nav>
  )
}
