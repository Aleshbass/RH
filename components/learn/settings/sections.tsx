'use client'

/** What each part of Learn's settings shows (SettingsWindow.tsx). */

import { useState, type ComponentType, type ReactNode } from 'react'
import Link from 'next/link'
import { useClerk, useUser } from '@clerk/nextjs'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { ArrowRight, CalendarDays, FileText, LogOut, Mail, Moon, Plus, ShieldCheck, Trash2, UserCog, Volume2 } from '@/components/icons'
import { DeleteAccountButton } from '@/components/account/DeleteAccountButton'
import { errorMessage } from '@/components/partners/portal/shared'
import { AI_CREDITS, amount, LEARN_PLANS, naira } from '@/lib/learn/plans'
import { GOALS_FOR, goalNow } from '@/lib/learn/home'
import { GOAL_LABEL } from '@/lib/learn/start'
import { PLAN_MINUTES } from '@/lib/learn/study'
import { TALK } from '@/lib/learn/talk'
import { cn } from '@/lib/utils'
import { day, nextMonth } from '../plans/AiLeft'
import { PLANS_PATH, plansApi } from '../plans/plansApi'
import { useLearnerIdentity } from '../platform/identity'
import { learnPath, mainSiteUrl, WELCOME_PATH } from '../platform/learnApi'
import { useLearnDark, useToggleLearnTheme } from '../platform/theme'
import { pillInk, pillOutline } from '../shared'
import { setVoiceOn, voiceOn } from '../sims/simAudio'
import { newSetPath, setPath, setsApi, type MySet } from '../study/studyApi'
import { settingsApi, type Section } from './settingsApi'

type Props = { close: () => void; go: (section: Section) => void }
const SUPPORT_EMAIL = 'support@physioaroundme.com'
const box = 'rounded-3xl learn-raise bg-white p-5 shadow-soft'
const Waiting = () => <div aria-label="Loading" className="h-32 animate-pulse rounded-3xl bg-rh-ink/[0.05]" />

/** One line of a list: an icon, what it is, and a switch or an arrow. */
function Line({ icon: Icon, title, sub, end }: { icon: ComponentType<{ className?: string }>; title: string; sub?: string; end?: ReactNode }) {
  return (
    <>
      <Icon className="h-4 w-4 shrink-0 text-rh-ink/55" />
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-semibold leading-6">{title}</span>
        {sub && <span className="block text-sm leading-5 text-rh-ink/55">{sub}</span>}
      </span>
      {end ?? <ArrowRight className="h-4 w-4 shrink-0 text-rh-ink/35" />}
    </>
  )
}
const line = 'flex min-h-16 w-full items-center gap-4 px-5 py-3 text-left transition hover:bg-rh-ink/[0.03]'
const List = ({ children }: { children: ReactNode }) => <div className="divide-y divide-rh-ink/[0.07] overflow-hidden rounded-3xl learn-raise bg-white shadow-soft">{children}</div>

function SwitchLine({ icon, title, sub, on, onChange }: { icon: ComponentType<{ className?: string }>; title: string; sub?: string; on: boolean; onChange: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={onChange} className={line}>
      <Line
        icon={icon}
        title={title}
        sub={sub}
        end={
          <span className={cn('relative h-7 w-12 shrink-0 rounded-full transition-colors', on ? 'bg-[#00cd0f]' : 'bg-rh-ink/20')}>
            <span className={cn('absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-[#fff] shadow transition-transform', on && 'translate-x-5')} />
          </span>
        }
      />
    </button>
  )
}

function Choices<T extends string | number>({ title, options, value, onPick }: { title: string; options: { value: T; label: string }[]; value: T | null; onPick: (value: T) => void }) {
  return (
    <fieldset className={box}>
      <legend className="float-left text-[16px] font-semibold">{title}</legend>
      <div className="clear-both flex flex-wrap gap-2 pt-3">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={o.value === value}
            onClick={() => onPick(o.value)}
            className={cn('h-11 rounded-full px-4 text-[15px] font-semibold transition active:scale-95', o.value === value ? 'bg-[#00cd0f] text-[rgb(11_19_18)]' : 'bg-rh-ink/[0.06] hover:bg-rh-ink/10')}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function Account({ close }: Props) {
  const identity = useLearnerIdentity()
  const { user } = useUser()
  const { openUserProfile, signOut } = useClerk()
  if (!identity?.signedIn) return <Waiting />
  const name = user?.fullName || identity.firstName || 'Your account'
  const p = identity.profile
  const about = p?.kind === 'student' ? [p.school, p.studentLevel].filter(Boolean).join(', ') : p?.kind === 'physio' ? 'Clinician' : p?.profession
  return (
    <>
      <div className={box}>
        <p className="truncate text-xl font-semibold">{name}</p>
        {user?.primaryEmailAddress && <p className="truncate text-[15px] text-rh-ink/60">{user.primaryEmailAddress.emailAddress}</p>}
      </div>
      <List>
        <Link href={p ? `${WELCOME_PATH}?edit=1` : WELCOME_PATH} onClick={close} className={line}>
          <Line icon={UserCog} title={!p ? 'Tell us about you' : p.kind === 'student' ? 'School and level' : 'What you do'} sub={about || undefined} />
        </Link>
        <button
          type="button"
          className={line}
          onClick={() => {
            // The sign-in window opens by itself, not over this one
            close()
            openUserProfile()
          }}
        >
          <Line icon={ShieldCheck} title="Name, photo and sign-in" sub="Email, password and devices" />
        </button>
        <button type="button" className={line} onClick={() => void signOut({ redirectUrl: learnPath() })}>
          <Line icon={LogOut} title="Sign out" end={<span />} />
        </button>
      </List>
    </>
  )
}

export function Preferences({ close }: Props) {
  const dark = useLearnDark()
  const toggle = useToggleLearnTheme()
  const [voice, setVoice] = useState(voiceOn)
  const identity = useLearnerIdentity()
  const mine = useQuery(settingsApi.mine, {})
  const save = useMutation(settingsApi.saveAims)
  // What they just tapped, until it comes back saved
  const [picked, setPicked] = useState<Parameters<typeof save>[0]>({})
  const pick = async (next: typeof picked) => {
    const before = picked
    setPicked({ ...picked, ...next })
    try {
      await save(next)
    } catch (err) {
      setPicked(before)
      toast.error(errorMessage(err, 'We couldn’t save that. Please try again.'))
    }
  }
  return (
    <>
      <List>
        <SwitchLine icon={Moon} title="Dark mode" on={dark} onChange={() => toggle()} />
        <SwitchLine
          icon={Volume2}
          title="Patients speak out loud"
          sub="Off: you read what they say"
          on={voice}
          onChange={() => {
            setVoiceOn(!voice)
            setVoice(!voice)
          }}
        />
      </List>
      {mine === undefined || identity === undefined ? (
        <Waiting />
      ) : identity.signedIn && identity.profile ? (
        <>
          <Choices title="What you’re here for" value={goalNow(picked.goal ?? mine?.goal)} options={GOALS_FOR[identity.profile.kind].map((g) => ({ value: g, label: GOAL_LABEL[g] }))} onPick={(goal) => void pick({ goal })} />
          <p className="px-1 text-sm leading-5 text-rh-ink/55">Home puts this first.</p>
          {goalNow(picked.goal ?? mine?.goal) === 'exam' && (
          <Choices title="Time to study each day" value={picked.minutesPerDay ?? mine?.minutesPerDay ?? null} options={PLAN_MINUTES.map((m) => ({ value: m, label: `${m} min` }))} onPick={(minutesPerDay) => void pick({ minutesPerDay })} />
          )}
        </>
      ) : (
        <List>
          <Link href={WELCOME_PATH} onClick={close} className={line}>
            <Line icon={CalendarDays} title="Set up my Learn" sub="Two quick questions, so Home fits you" />
          </Link>
        </List>
      )}
    </>
  )
}

export function Plan({ close, go }: Props) {
  const state = useQuery(plansApi.state, {})
  const mine = useQuery(settingsApi.mine, {})
  if (!state?.signedIn) return <Waiting />
  return (
    <>
      <div className={box}>
        {state.team ? (
          <p className="text-lg font-semibold">You’re on the Learn team, so nothing is limited.</p>
        ) : state.passes.length ? (
          <ul className="grid gap-3">
            {state.passes.map((p) => (
              <li key={`${p.plan}${p.endsAt}`}>
                <p className="text-xl font-semibold">{LEARN_PLANS[p.plan].name}</p>
                <p className="text-[15px] text-rh-ink/60">Until {day(p.endsAt)}. It doesn’t renew by itself.</p>
              </li>
            ))}
          </ul>
        ) : (
          <>
            <p className="text-xl font-semibold">Free plan</p>
            <p className="text-[15px] leading-6 text-rh-ink/60">A little AI each month, and everything you’ve already made.</p>
          </>
        )}
        {!state.team && (
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href={PLANS_PATH} onClick={close} className={cn(pillInk, 'h-12 flex-1 whitespace-nowrap')}>
              {state.passes.length ? 'Add time' : 'See plans'}
            </Link>
            <button type="button" onClick={() => go('usage')} className={cn(pillOutline, 'h-12 flex-1 whitespace-nowrap')}>
              What’s left
            </button>
          </div>
        )}
      </div>
      {mine && mine.payments.length > 0 && (
        <div className={box}>
          <h4 className="text-[16px] font-semibold">Payments</h4>
          <ul className="mt-2 divide-y divide-rh-ink/[0.07]">
            {mine.payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-4 py-3">
                <span>
                  <span className="block text-[15px] font-semibold">{LEARN_PLANS[p.plan].name}</span>
                  <span className="block text-sm text-rh-ink/55">
                    {new Date(p.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' })}
                    {p.byLink && ', paid from your link'}
                  </span>
                </span>
                <span className="text-right text-[15px] font-semibold">
                  {naira(p.amountKobo)}
                  {p.refunded && <span className="block text-sm font-normal text-rh-ink/55">Refunded</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="px-1 text-sm leading-5 text-rh-ink/55">
        Something wrong with a payment? Write to{' '}
        <a href={`mailto:${SUPPORT_EMAIL}`} className="font-semibold underline underline-offset-4">
          {SUPPORT_EMAIL}
        </a>
      </p>
    </>
  )
}

/** What one of each takes from the AI they have. */
const USES = [
  { label: 'study set', credits: AI_CREDITS.set },
  { label: 'podcast', credits: AI_CREDITS.podcast },
  { label: 'minute with Gama', credits: TALK.creditsPerMinute },
  { label: 'tutor question', credits: AI_CREDITS.ask },
]

export function Usage({ close }: Props) {
  const state = useQuery(plansApi.state, {})
  if (!state?.signedIn) return <Waiting />
  if (state.team) return <div className={cn(box, 'text-lg font-semibold')}>You’re on the Learn team, so nothing is limited.</div>
  const bars = state.passes.length
    ? state.passes.map((p) => ({ name: LEARN_PLANS[p.plan].name, total: p.credits, left: p.left, when: `Ends ${day(p.endsAt)}` }))
    : [{ name: 'Free plan', total: state.free.credits, left: state.free.left, when: `Starts again ${day(nextMonth())}` }]
  const left = bars.reduce((n, b) => n + b.left, 0)
  return (
    <>
      <div className={cn(box, 'grid gap-5')}>
        {bars.map((b) => {
          // Never "0% used" once something has been
          const used = Math.min(100, Math.ceil(((b.total - b.left) / b.total) * 100))
          return (
            <div key={`${b.name}${b.when}`}>
              <p className="flex items-baseline justify-between gap-4">
                <span className="text-lg font-semibold">{b.name}</span>
                <span className="text-[15px] text-rh-ink/60">{used}% used</span>
              </p>
              <div className="mt-3 h-3 overflow-hidden rounded-full bg-rh-ink/10" role="img" aria-label={`${used}% of ${b.name} used`}>
                <div className="h-full rounded-full bg-[#00cd0f]" style={{ width: `${used}%` }} />
              </div>
              <p className="mt-2 text-sm text-rh-ink/55">{b.when}</p>
            </div>
          )
        })}
        <div className="flex items-center justify-between gap-4 border-t border-rh-ink/[0.07] pt-5">
          <p className="text-[16px] font-semibold">Need more room?</p>
          <Link href={PLANS_PATH} onClick={close} className="flex h-11 shrink-0 items-center rounded-full bg-[#00cd0f] px-5 text-[15px] font-semibold text-[rgb(11_19_18)] transition active:scale-95">
            {state.passes.length ? 'Add time' : 'See plans'}
          </Link>
        </div>
      </div>
      <div className={box}>
        <h4 className="text-[16px] font-semibold">What’s left is enough for one of these</h4>
        <ul className="mt-3 grid grid-cols-2 gap-2">
          {USES.map((u) => {
            const n = Math.floor(left / u.credits)
            return (
              <li key={u.label} className={cn('rounded-2xl bg-rh-ink/[0.05] p-4', n === 0 && 'opacity-50')}>
                <span className="block text-2xl font-semibold leading-7">{n}</span>
                <span className="text-sm leading-5 text-rh-ink/60">{n === 1 ? u.label : u.label === 'minute with Gama' ? 'minutes with Gama' : `${u.label}s`}</span>
              </li>
            )
          })}
        </ul>
        <p className="mt-4 text-sm leading-5 text-rh-ink/55">Going over cards, tests and podcasts you’ve already made never uses any.</p>
      </div>
    </>
  )
}

export function Notes({ close }: Props) {
  const sets = useQuery(setsApi.mine, {})
  if (!sets) return <Waiting />
  return (
    <>
      {sets.length > 0 && (
        <List>
          {sets.map((s) => (
            <NoteLine key={s.id} set={s} close={close} />
          ))}
        </List>
      )}
      <Link href={newSetPath('upload')} onClick={close} className={cn(pillInk, 'h-12 w-full')}>
        <Plus className="h-4 w-4" /> {sets.length ? 'Add notes' : 'Add your first lecture'}
      </Link>
      {sets.length > 0 && <p className="px-1 text-sm leading-5 text-rh-ink/55">Deleting notes also deletes the cards, tests and podcast made from them.</p>}
    </>
  )
}

function NoteLine({ set, close }: { set: MySet; close: () => void }) {
  const remove = useMutation(setsApi.remove)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  if (asking) {
    return (
      <div className="flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3">
        <p className="min-w-0 flex-1 basis-40 text-[15px] font-semibold">Delete “{set.title}”?</p>
        <div className="flex gap-2">
          <button type="button" autoFocus disabled={busy} onClick={() => setAsking(false)} className="h-11 rounded-full bg-rh-ink/[0.06] px-4 text-[15px] font-semibold">
            Keep
          </button>
          <button
            type="button"
            disabled={busy}
            className="h-11 rounded-full bg-red-600 px-4 text-[15px] font-semibold text-[#fff] disabled:opacity-60"
            onClick={async () => {
              setBusy(true)
              try {
                await remove({ setId: set.id })
              } catch (err) {
                toast.error(errorMessage(err, 'We couldn’t delete that. Please try again.'))
                setBusy(false)
                setAsking(false)
              }
            }}
          >
            {busy ? 'Deleting' : 'Delete'}
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="flex items-center">
      <Link href={setPath(set.id)} onClick={close} className={cn(line, 'min-w-0 flex-1 pr-2')}>
        <Line icon={FileText} title={set.title} sub={set.making && !set.cards ? 'Being made now' : `${amount(set.cards, 'card')}, ${amount(set.questions, 'question')}`} end={<span />} />
      </Link>
      <button type="button" aria-label={`Delete ${set.title}`} onClick={() => setAsking(true)} className="mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-rh-ink/45 transition hover:bg-rh-ink/[0.06] hover:text-red-600">
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  )
}

export function Data({ go }: Props) {
  return (
    <>
      <List>
        <button type="button" className={line} onClick={() => go('notes')}>
          <Line icon={FileText} title="Delete some of my notes" />
        </button>
        <a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('A copy of my Rehabify Learn data')}`} className={line}>
          <Line icon={Mail} title="Ask for a copy of my data" sub={SUPPORT_EMAIL} />
        </a>
        <Link href={mainSiteUrl('/privacy-policy')} className={line}>
          <Line icon={ShieldCheck} title="Privacy policy" />
        </Link>
      </List>
      <div className={box}>
        <h4 className="text-[16px] font-semibold">Delete my account</h4>
        <p className="mb-4 mt-1 text-[15px] leading-6 text-rh-ink/60">This is one account for all of Rehabify, so it closes your physio or patient account too.</p>
        <DeleteAccountButton
          triggerClassName="inline-flex h-11 items-center rounded-full bg-red-600/10 px-5 text-[15px] font-semibold text-red-600"
          contentClassName="z-[120]"
          kept="Your study notes are deleted. Your community posts, and records the law says we must keep such as payments, stay under the name “Deleted user”."
        />
      </div>
    </>
  )
}
