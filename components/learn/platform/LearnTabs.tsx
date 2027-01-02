'use client'

/**
 * The bar at the bottom of Learn's main pages on phones and tablets, for signed-in members: the same
 * five places, in the same order, wherever they are (named by what's in them: owner, 2 Jan 2027). Not on pages that fill the screen or have a bar
 * of their own (a study set, an exam, a post, a Space).
 */

import type { ComponentType } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { GraduationCap, House, Layers, MessageCircle, Stethoscope } from '@/components/icons'
import { cn } from '@/lib/utils'
import { SIMULATIONS_PATH } from '../sims/simApi'
import { COMMUNITY_PATH } from '../social/socialApi'
import { STUDY_PATH } from '../study/studyApi'
import { useLearnerIdentity } from './identity'
import { learnPath } from './learnApi'

export type Place = { href: string; label: string; icon: ComponentType<{ className?: string }> }
/** Learn's main places, in order: the phone bar and the computer menu */
export const PLACES: Place[] = [
  { href: learnPath(), label: 'Home', icon: House },
  { href: STUDY_PATH, label: 'My notes', icon: Layers },
  { href: SIMULATIONS_PATH, label: 'Patients', icon: Stethoscope },
  { href: learnPath('/courses'), label: 'Courses', icon: GraduationCap },
  { href: COMMUNITY_PATH, label: 'Community', icon: MessageCircle },
]

/** "/learn/study" on the main site and "/study" on Learn's own are the same place. */
const plain = (path: string) => path.split('?')[0].replace(/^\/learn(?=\/|$)/, '').replace(/\/$/, '') || '/'
export function isAt(pathname: string, href: string): boolean {
  const at = plain(pathname)
  const to = plain(href)
  // Live Spaces are part of the community
  if (to === '/community' && (at === '/spaces' || at.startsWith('/spaces/'))) return true
  return at === to || (to !== '/' && at.startsWith(`${to}/`))
}
const PAGES = new Set(['/', '/study', '/simulations', '/courses', '/courses/my', '/community', '/spaces', '/progress', '/plans'])

export function useHasTabs(): boolean {
  const pathname = usePathname() ?? ''
  const identity = useLearnerIdentity()
  return Boolean(identity?.signedIn) && PAGES.has(plain(pathname))
}

export function LearnTabs() {
  const pathname = usePathname() ?? ''
  if (!useHasTabs()) return null
  return (
    <>
      {/* Room for the bar, and for the Space that plays on above it (globals.css) */}
      <div aria-hidden className="learn-tabs-room h-[calc(4.25rem+env(safe-area-inset-bottom))] lg:hidden" />
      <nav aria-label="Main places" className="fixed inset-x-0 bottom-0 z-30 border-t border-rh-ink/[0.07] bg-learn-page pb-[env(safe-area-inset-bottom)] lg:hidden">
        <ul className="mx-auto grid h-[4.25rem] max-w-lg grid-cols-5">
          {PLACES.map(({ href, label, icon: Icon }) => {
            const on = isAt(pathname, href)
            return (
              <li key={label}>
                <Link href={href} aria-current={on ? 'page' : undefined} className={cn('flex h-full flex-col items-center justify-center gap-1 text-[11px] font-semibold transition active:scale-95', on ? 'text-rh-ink' : 'text-rh-ink/55')}>
                  <span className={cn('flex h-8 w-14 items-center justify-center rounded-full transition-colors', on && 'bg-[#00cd0f] text-[rgb(11_19_18)]')}>
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  {label}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
    </>
  )
}
