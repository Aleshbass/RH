'use client'

/**
 * /community/teach: learners teaching each other (peer learning, Dec 2026). Teaching posts from the
 * rooms you can see, "Reviewed by Rehabify" first, filterable by skill. Anyone can teach: the post
 * goes through the same privacy check and moderation as every post.
 */

import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useQuery } from 'convex/react'
import { motion, useReducedMotion } from 'framer-motion'
import { BadgeCheck, Bookmark, Heart, MessageCircle, PlayCircle, Plus, Presentation } from '@/components/icons'
import { cn } from '@/lib/utils'
import { displayFont, pillInk } from '../shared'
import { communityApi, COMMUNITY_PATH, peerApi, postPath, TEACH_PATH, type PeerCard } from './socialApi'
import { EmptyState, JoinPrompt, Skeleton } from './ui'
import { BackToCommunity, PostComposer } from './Community'

export function PeerCardView({ card, index = 0 }: { card: PeerCard; index?: number }) {
  const reduce = useReducedMotion()
  return (
    <motion.li initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: Math.min(index, 8) * 0.03 }}>
      <Link href={postPath(card.id)} className="group flex h-full flex-col overflow-hidden rounded-3xl border border-rh-ink/[0.07] bg-white transition hover:border-rh-ink/15 hover:shadow-soft">
        <div className="relative aspect-[16/9] bg-rh-cream">
          {card.cover ? (
            <Image src={card.cover} alt="" fill sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" unoptimized className="object-cover" />
          ) : (
            <span className="absolute inset-0 flex items-end bg-rh-ink p-4">
              <span className={cn('line-clamp-3 text-lg leading-snug text-white/90', displayFont)}>{card.title}</span>
            </span>
          )}
          {card.video && (
            <span className="absolute inset-0 flex items-center justify-center">
              <PlayCircle className="h-10 w-10 text-white drop-shadow" />
            </span>
          )}
          {card.reviewed && (
            <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-rh-ink/90 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">
              <BadgeCheck className="h-3 w-3 text-rh-lime" /> Reviewed by Rehabify
            </span>
          )}
        </div>
        <div className="flex flex-1 flex-col p-4">
          {card.skillLabel && <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-rh-ink/45">{card.skillLabel}</p>}
          <h3 className="mt-1 line-clamp-2 text-[15px] font-semibold leading-snug text-rh-ink group-hover:underline group-hover:decoration-rh-ink/30 group-hover:underline-offset-4">
            {card.title}
          </h3>
          <p className="mt-1 line-clamp-2 text-[13px] leading-5 text-rh-ink/60">{card.excerpt}</p>
          <div className="flex-1" />
          <p className="mt-3 flex items-center gap-3 text-xs text-rh-ink/50">
            <span className="min-w-0 flex-1 truncate">By {card.author}</span>
            <span className="inline-flex items-center gap-1">
              <Heart className="h-3 w-3" /> {card.helpfulCount}
            </span>
            <span className="inline-flex items-center gap-1">
              <MessageCircle className="h-3 w-3" /> {card.replyCount}
            </span>
            <span className="inline-flex items-center gap-1">
              <Bookmark className="h-3 w-3" /> {card.saveCount}
            </span>
          </p>
        </div>
      </Link>
    </motion.li>
  )
}

export function TeachingFeed() {
  const [skill, setSkill] = useState<string | null>(null)
  const data = useQuery(peerApi.teaching, skill ? { skill } : {})
  const home = useQuery(communityApi.home, {})
  const [composing, setComposing] = useState(false)

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-20 pt-6 sm:px-6 sm:pt-10">
      <BackToCommunity />
      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className={cn('text-[32px] leading-tight tracking-tight text-rh-ink sm:text-[44px]', displayFont)}>Learn from each other</h1>
          <p className="mt-1 max-w-xl text-[15px] leading-6 text-rh-ink/60">
            Students and physios explaining what they know, in words, pictures and video. The Rehabify team reviews the best.
          </p>
        </div>
        {home?.member && (
          <button type="button" onClick={() => setComposing(true)} className={cn(pillInk, 'h-11 px-5')}>
            <Plus className="h-4 w-4" /> Teach something
          </button>
        )}
      </div>

      {data === null ? (
        <div className="mt-6">
          <JoinPrompt signedIn={Boolean(home?.signedIn)} returnTo={TEACH_PATH} />
        </div>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSkill(null)}
              className={cn('rounded-full px-3.5 py-1.5 text-sm font-semibold', !skill ? 'bg-rh-ink text-white' : 'bg-white text-rh-ink/65 ring-1 ring-inset ring-rh-ink/10')}
            >
              All
            </button>
            {(data?.skills ?? []).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSkill(s.id)}
                className={cn('rounded-full px-3.5 py-1.5 text-sm font-semibold', skill === s.id ? 'bg-rh-ink text-white' : 'bg-white text-rh-ink/65 ring-1 ring-inset ring-rh-ink/10')}
              >
                {s.label}
              </button>
            ))}
          </div>
          {data === undefined ? (
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-72 rounded-3xl" />
              ))}
            </div>
          ) : data.posts.length === 0 ? (
            <div className="mt-6">
              <EmptyState icon={<Presentation className="h-5 w-5" />} title="Nothing here yet">
                Explain something you understand well: a special test, a red flag, how you remember the brachial plexus. Others learn, and good posts earn points.
              </EmptyState>
            </div>
          ) : (
            <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.posts.map((card, i) => (
                <PeerCardView key={card.id} card={card} index={i} />
              ))}
            </ul>
          )}
        </>
      )}
      {home?.rooms && (
        <PostComposer open={composing} onClose={() => setComposing(false)} rooms={home.rooms} defaultKind="teach" />
      )}
      <p className="mt-10 text-center text-xs text-rh-ink/45">
        Never share anything that could identify a patient. <Link href={COMMUNITY_PATH} className="font-semibold underline underline-offset-2">Community rules</Link>
      </p>
    </main>
  )
}
