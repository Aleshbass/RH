'use client'

/**
 * Learn home for signed-in members (owner, 1 Jan 2027: the order after signing in was confusing).
 * One next step first, chosen from what they've done and what they came for; then their notes, a
 * patient to treat, their courses and the community. Notes live on Study, cases on Patients: this page
 * only ever shows the next one. (Mary's community-first home, 17 Nov 2026, is now Community's own tab.)
 */

import { useState, type ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useQuery } from 'convex/react'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, CalendarDays, Crown, Flame, GraduationCap, HeartPulse, Layers, MessageSquare, Radio, Stethoscope, Users } from '@/components/icons'
import { cn } from '@/lib/utils'
import { groupTone, joinableGroupsRef } from '@/lib/learnAdminsApi'
import { Gama, type GamaPose } from '../gama/Gama'
import { journeyById, journeySteps } from '@/lib/learn/journey'
import { journeyApi, journeyPath } from '../journey/journeyApi'
import { displayFont, usePublicCohort, type PublicCohort } from '../shared'
import { CoverImage, useCatalog, type CatalogItem } from './catalog'
import { useLearnerIdentity } from './identity'
import { learnPath, START_PATH } from './learnApi'
import { LinkRow } from './LinkRow'
import { COMMUNITY_PATH, communityApi, postPath, relativeTime, roomPath, spacePath, spacesApi, type PostSummary } from '../social/socialApi'
import { Avatar, Skeleton, SpaceAvatar } from '../social/ui'
import { GroupChip, GroupPicker, useNeedsGroup } from '../social/GroupPicker'
import { GroupAvatar } from '../social/GroupAvatar'
import { LoveCount } from '../social/Love'
import { FirstLecture, SetsRow } from '../study/MySets'
import { PlanCard, PlanSheet } from '../study/PlanCard'
import { PASTEL, type Pastel } from '../study/play'
import { ANATOMY_PATH, cardsPath, setPath, setsApi, STUDY_PATH, studyApi, type MySet, type StudyHome as Home } from '../study/studyApi'
import { SIMULATIONS_PATH } from '../sims/simApi'
import { schoolApi } from '../schools/schoolApi'
import { MyPacks } from '../schools/MyPacks'

const INK = 'text-[rgb(11_19_18)]'
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`

function greeting(now = new Date()) {
  const h = now.getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}


function Section({ title, href, link = 'See all', children }: { title: string; href?: string; link?: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <div className="mb-4 flex items-end justify-between gap-4">
        <h2 className={cn('text-[26px] leading-8 tracking-tight text-rh-ink', displayFont)}>{title}</h2>
        {href && (
          <Link href={href} className="-my-2 inline-flex h-11 shrink-0 items-center gap-1.5 text-sm font-semibold text-rh-ink/70 hover:text-rh-ink">
            {link} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}

// ── The next step ─────────────────────────────────────────────────────────────

/** One card, one button, with Gama saying what it is. */
function NextStep({ title, sub, button, href, tone = 'mint', pose = 'point' }: { title: string; sub: string; button: string; href: string; tone?: Pastel; pose?: GamaPose }) {
  return (
    <section className={cn('overflow-hidden rounded-[2.25rem] px-5 pb-5 pt-4 sm:px-8 sm:pb-8', PASTEL[tone])}>
      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0 pb-4">
          <h2 className={cn('text-balance text-[32px] leading-[1.05] tracking-tight [overflow-wrap:anywhere] sm:text-[44px]', displayFont)}>{title}</h2>
          <p className="mt-2 text-[16px] leading-6 opacity-75">{sub}</p>
        </div>
        <Gama pose={pose} className="h-32 w-auto shrink-0 sm:h-44" />
      </div>
      <Link href={href} className={cn('flex h-14 items-center justify-center gap-2 rounded-full bg-[#00cd0f] px-5 text-base font-semibold transition active:scale-[0.98]', INK)}>
        {button} <ArrowRight className="h-4 w-4 shrink-0" />
      </Link>
    </section>
  )
}

function Now({ home, sets, hasCourse, asked, onDate }: { home: Home; sets: MySet[]; hasCourse: boolean; asked: boolean; onDate: () => void }) {
  if (asked) return <NextStep title="Hi, I’m Gama" sub="Two quick questions, so this page fits you." button="Set up my Learn" href={START_PATH} pose="hello" />
  if (home.plan) return <PlanCard plan={home.plan} home={home} onEdit={onDate} />
  const due = sets.find((s) => s.due > 0)
  if (due) return <NextStep title={`${plural(due.due, 'card')} to go over`} sub={due.title} button="Carry on" href={setPath(due.id, 'cards')} pose="study" />
  if (home.due > 0) return <NextStep title={`${plural(home.due, 'card')} to go over`} sub="From your courses" button="Carry on" href={cardsPath()} pose="study" />
  if (sets[0]) return <NextStep title={sets[0].making ? 'Your set is nearly ready' : 'Test yourself'} sub={sets[0].title} button={sets[0].making ? 'Open it' : 'Start the quiz'} href={setPath(sets[0].id, sets[0].making ? 'cards' : 'test')} tone="sky" />
  // Nothing of their own yet: what they said they came for
  if (home.goal === 'patients') return <NextStep title="Meet your first patient" sub="Ask, examine, decide. Then see how an expert does it." button="Choose a patient" href={SIMULATIONS_PATH} tone="sky" pose="hello" />
  if (home.goal === 'certificate' && !hasCourse) return <NextStep title="Pick your first course" sub="Finish it and you get a certificate anyone can check." button="See the courses" href={learnPath('/courses')} tone="butter" pose="cheer" />
  return <FirstLecture />
}

// ── Treat a patient ───────────────────────────────────────────────────────────

function CaseOfWeekRow() {
  const week = useQuery(schoolApi.caseOfWeek, {})
  if (!week) return null
  return <LinkRow href={learnPath(`/simulations/${week.slug}`)} icon={HeartPulse} title={week.title} sub={week.board.me ? `Case of the week. You got ${week.board.me.score}%` : 'Case of the week'} className="mt-2.5" />
}

/** Two doors side by side: a patient to follow, and the body. */
function Door({ href, image, title, sub, done }: { href: string; image: ReactNode; title: string; sub: string; done?: { n: number; of: number } }) {
  return (
    <Link href={href} className="group flex min-w-0 flex-1 flex-col overflow-hidden rounded-[1.75rem] learn-fixed-dark bg-[#0b1312] text-[#fff] transition active:scale-[0.98]">
      <span className="relative block h-32 overflow-hidden sm:h-44">{image}</span>
      <span className="flex flex-1 flex-col p-4">
        <span className={cn('block text-[20px] leading-6 tracking-tight sm:text-[24px] sm:leading-7', displayFont)}>{title}</span>
        <span className="mt-1 block text-sm leading-5 text-[#fff]/65">{sub}</span>
        {done && (
          <span className="mt-auto flex w-full gap-1 pt-3" role="img" aria-label={`${done.n} of ${done.of} steps done`}>
            {Array.from({ length: done.of }, (_, i) => (
              <span key={i} className={cn('h-1.5 flex-1 rounded-full', i < done.n ? 'bg-[#00cd0f]' : 'bg-[#fff]/20')} />
            ))}
          </span>
        )}
      </span>
    </Link>
  )
}

function Patients({ anatomy }: { anatomy: boolean }) {
  const j = journeyById('ankle-sprain')
  const view = useQuery(journeyApi.get, j ? { id: j.id } : 'skip')
  const steps = view ? journeySteps({ toured: view.toured, solved: view.solved, stage: view.stage, followed: Boolean(view.follow?.done) }) : null
  return (
    <Section title="Treat a patient" href={SIMULATIONS_PATH}>
      <div className="flex gap-2.5">
        {anatomy && j && steps && (
          <Door
            href={journeyPath(j.id)}
            image={<Image src={j.cover} alt={j.coverAlt} fill sizes="(min-width: 1024px) 320px, 50vw" className="object-cover transition-transform duration-700 group-hover:scale-[1.03]" />}
            title={j.title}
            sub={steps.every((s) => s.done) ? 'See how you did' : steps.some((s) => s.done) ? 'Carry on' : 'Five short steps'}
            done={{ n: steps.filter((s) => s.done).length, of: steps.length }}
          />
        )}
        {anatomy && (
          <Door
            href={ANATOMY_PATH}
            image={<Image src="/learn/body/all.webp" alt="" width={640} height={1600} className="absolute left-1/2 top-3 h-[300%] w-auto max-w-none -translate-x-1/2" />}
            title="The body, in 3D"
            sub="Learn the parts, then find what’s wrong"
          />
        )}
      </div>
      <CaseOfWeekRow />
      <LinkRow href={SIMULATIONS_PATH} icon={Stethoscope} title="Talk to a patient" sub="Ask, examine, decide" className="mt-2.5" />
    </Section>
  )
}

// ── Courses ───────────────────────────────────────────────────────────────────

function CompactCourse({ item }: { item: CatalogItem }) {
  return (
    <Link href={item.href} className="group flex gap-3 rounded-2xl p-2 transition hover:bg-rh-cream/70">
      <span className="relative aspect-[4/3] w-24 shrink-0 overflow-hidden rounded-xl bg-rh-cream sm:w-28">
        <CoverImage cover={item.cover} sizes="112px" className="transition duration-500 group-hover:scale-[1.04]" />
        {item.isLive && (
          <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-rh-lime px-1.5 py-0.5 text-[10px] font-bold text-[#0a0a0a]">
            <Radio className="h-2.5 w-2.5" /> Live
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1 py-0.5">
        <span className="line-clamp-2 text-[15px] font-semibold leading-snug text-rh-ink">{item.title}</span>
        <span className="mt-1 block truncate text-xs text-rh-ink/55">{[item.instructor?.name, item.lengthLabel].filter(Boolean).join(' · ') || item.facts[0]}</span>
        <span className="mt-1.5 inline-flex text-xs font-semibold text-rh-ink">
          {item.isEnrolled ? 'Continue' : item.badge?.label ?? item.price}
        </span>
      </span>
    </Link>
  )
}


// ── Community ─────────────────────────────────────────────────────────────────

function LiveSpaceStrip() {
  const spaces = useQuery(spacesApi.list, {})
  const live = spaces?.live[0]
  if (!live) return null
  return (
    <Link
      href={spacePath(live.id)}
      className="group mt-6 flex items-center gap-4 rounded-[1.5rem] bg-rh-ink px-5 py-4 text-white transition hover:bg-[rgb(3_8_7)]"
    >
      <span className="relative flex h-11 w-11 shrink-0 items-center justify-center">
        <span className="absolute -inset-1 animate-ping rounded-full bg-rh-lime/25" />
        <SpaceAvatar name={live.host.name} imageUrl={live.host.imageUrl} size={44} className="relative bg-white/10 text-white/80" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-rh-lime">
          <span className="h-1.5 w-1.5 rounded-full bg-rh-lime" /> Live now
        </span>
        <span className="mt-0.5 block truncate text-[15px] font-semibold">{live.title}</span>
        <span className="block truncate text-sm text-white/55">with {live.host.name}</span>
      </span>
      <span className="hidden items-center gap-1.5 text-sm font-semibold text-rh-lime sm:inline-flex">
        Listen in <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
      </span>
    </Link>
  )
}

function CompactPost({ post, index }: { post: PostSummary; index: number }) {
  const reduce = useReducedMotion()
  return (
    <motion.li initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: Math.min(index, 6) * 0.04 }}>
      <Link href={postPath(post.id)} className="group flex gap-3 rounded-2xl px-2 py-3 transition hover:bg-rh-cream/70 sm:px-3">
        <Avatar name={post.author?.name ?? 'Member'} imageUrl={post.author?.imageUrl} size={36} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate text-sm font-semibold text-rh-ink">{post.author?.name ?? 'Former member'}</span>
            <GroupChip group={post.author?.group} />
            <span className="text-xs text-rh-ink/45">{relativeTime(post.lastActivityAt)}</span>
          </span>
          <span className="mt-0.5 block break-words text-[15px] font-semibold leading-snug text-rh-ink [overflow-wrap:anywhere] group-hover:underline group-hover:decoration-rh-ink/25 group-hover:underline-offset-4">
            {post.title}
          </span>
          <span className="mt-1 flex items-center gap-3 text-xs text-rh-ink/50">
            <span className="truncate">in {post.room.title}</span>
            <span className="inline-flex shrink-0 items-center gap-1">
              {/* The last people to reply, as on the community feed */}
              {post.lastRepliers.length > 0 ? (
                <span className="mr-0.5 flex -space-x-1.5">
                  {post.lastRepliers.map((person, i) => (
                    <Avatar key={`${person.name}-${i}`} name={person.name} imageUrl={person.imageUrl} size={18} className="ring-2 ring-white" />
                  ))}
                </span>
              ) : (
                <MessageSquare className="h-3 w-3" />
              )}{' '}
              {post.replyCount}
            </span>
            <LoveCount count={post.helpfulCount} className="shrink-0" />
          </span>
        </span>
      </Link>
    </motion.li>
  )
}

function MyGroupCard() {
  const data = useQuery(joinableGroupsRef, {})
  const group = data?.myGroup
  if (!group) return null
  const info = data.groups.find((g) => g.id === group.id)
  const tone = groupTone(info?.color)
  return (
    <Link
      href={roomPath(group.roomSlug)}
      className="group mt-4 flex items-center gap-3 rounded-2xl p-3.5 transition hover:brightness-[0.98]"
      style={{ background: tone.soft }}
    >
      {info?.imageUrl ? (
        <GroupAvatar group={info} size={40} />
      ) : (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white" style={{ color: tone.ink }}>
          <Users className="h-4 w-4" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-rh-ink">
          {group.name}
          {group.role === 'lead' && <span className="ml-1.5 text-xs font-medium text-rh-ink/60">· you&apos;re the champion</span>}
        </span>
        <span className="flex items-center gap-1 truncate text-xs text-rh-ink/60">
          {info?.lead ? (
            <>
              <Crown className="h-3 w-3" /> {info.lead.name} · {info.memberCount} members
            </>
          ) : (
            `${info?.memberCount ?? 0} members`
          )}
        </span>
      </span>
      <ArrowRight className="h-4 w-4 shrink-0 text-rh-ink/40 transition group-hover:translate-x-0.5 group-hover:text-rh-ink" />
    </Link>
  )
}


function CommunityPeek() {
  const data = useQuery(communityApi.home, {})
  const posts = data?.latest.slice(0, 3)
  return (
    <div className="rounded-[1.75rem] learn-raise bg-white p-4 shadow-soft">
      {data === undefined ? (
        <Skeleton className="h-36 rounded-2xl" />
      ) : posts?.length ? (
        <ul className="divide-y divide-rh-ink/[0.06]">
          {posts.map((p, i) => (
            <CompactPost key={p.id} post={p} index={i} />
          ))}
        </ul>
      ) : (
        <p className="px-2 py-5 text-[15px] leading-6 text-rh-ink/60">Ask a question or share something you learnt this week.</p>
      )}
      <MyGroupCard />
    </div>
  )
}

function DashboardSkeleton() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-20 pt-6 sm:px-6 sm:pt-12" aria-busy>
      <Skeleton className="h-11 w-64 rounded-full" />
      <Skeleton className="mt-5 h-72 rounded-[2.25rem] lg:w-[60%]" />
    </main>
  )
}

export function LearnDashboard({ initialCohort }: { initialCohort?: PublicCohort | null }) {
  const identity = useLearnerIdentity()
  const cohort = usePublicCohort(initialCohort)
  const home = useQuery(studyApi.home, {})
  const sets = useQuery(setsApi.mine, {})
  const courses = useCatalog(cohort)
  const needsGroup = useNeedsGroup()
  const reduce = useReducedMotion()
  const [editing, setEditing] = useState(false)
  if (identity === undefined || !home || !sets || courses === undefined) return <DashboardSkeleton />
  if (!identity.signedIn) return null
  const mine = courses.filter((c) => c.isEnrolled)
  const asked = Boolean(identity.needsWelcome)
  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-20 pt-6 sm:px-6 sm:pt-12">
      <div className="flex items-center justify-between gap-4">
        <h1 className={cn('min-w-0 text-[30px] leading-[1.1] tracking-tight text-rh-ink [overflow-wrap:anywhere] sm:text-[44px]', displayFont)}>
          {greeting()}
          {identity.firstName ? `, ${identity.firstName}` : ''}
        </h1>
        {home.streak > 1 && (
          <span className={cn('flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-semibold', PASTEL.butter)}>
            <Flame className="h-4 w-4 text-orange-600" /> {home.streak} <span className="sr-only">days in a row</span>
          </span>
        )}
      </div>
      <div className="lg:grid lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:gap-10">
        <div className="min-w-0">
          <LiveSpaceStrip />
          <motion.div initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }} className="mt-5">
            <Now home={home} sets={sets} hasCourse={mine.length > 0} asked={asked} onDate={() => setEditing(true)} />
          </motion.div>
          {!home.plan && !asked && (sets.length > 0 || home.goal === 'exam') && (
            <LinkRow onClick={() => setEditing(true)} icon={CalendarDays} title="When is your exam?" sub="Set the date and get a short list each day" className="mt-2.5" />
          )}
          <MyPacks className="mt-6" />
          {sets.length > 0 && (
            <Section title="Your notes" href={STUDY_PATH}>
              <SetsRow sets={sets} />
            </Section>
          )}
          {sets.length === 0 && !asked && home.goal && !['exam', 'lectures'].includes(home.goal) && (
            <LinkRow href={STUDY_PATH} icon={Layers} title="Got lecture notes?" sub="Turn them into flashcards, a test and a podcast" className="mt-2.5" />
          )}
          <Patients anatomy={Boolean(home.anatomy)} />
        </div>
        <div className="min-w-0">
          <Section title={mine.length ? 'Your courses' : 'Courses'} href={learnPath(mine.length ? '/courses/my' : '/courses')}>
            {courses.length === 0 ? (
              <LinkRow href={learnPath('/courses')} icon={GraduationCap} title="Browse courses" sub="Video courses with certificates" />
            ) : (
              <div className="grid gap-1 rounded-[1.75rem] learn-raise bg-white p-3 shadow-soft">
                {(mine.length ? mine : courses).slice(0, mine.length ? 3 : 2).map((item) => (
                  <CompactCourse key={item.key} item={item} />
                ))}
              </div>
            )}
          </Section>
          <Section title="Community" href={COMMUNITY_PATH} link="Open">
            {needsGroup ? <GroupPicker className="rounded-[2rem] bg-rh-cream/60 p-5" /> : <CommunityPeek />}
          </Section>
        </div>
      </div>
      {editing && <PlanSheet home={home} onClose={() => setEditing(false)} />}
    </main>
  )
}
