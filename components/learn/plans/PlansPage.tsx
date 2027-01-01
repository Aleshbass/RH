'use client'

/**
 * /plans: pick a plan and pay, or ask a parent to (WhatsApp first). /pay/<code>: what the parent
 * sees. /plans/done: back from Paystack. Prices and allowances are in lib/learn/plans.ts.
 */

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useAction, useQuery } from 'convex/react'
import { motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { ArrowRight, Check, Copy, Gift, Heart, Info, Loader2, Mail, Share2, Smartphone, Users, WhatsApp } from '@/components/icons'
import { NewTag } from '@/components/common/NewTag'
import { errorMessage } from '@/components/partners/portal/shared'
import { askMessage, FREE_EXAMPLE, isPlanId, LEARN_PLANS, naira, type PlanId } from '@/lib/learn/plans'
import { cn } from '@/lib/utils'
import { learnSignUpHref } from '../platform/learnApi'
import { displayFont, fieldClass, pillInk, pillOutline } from '../shared'
import { learnShareUrl } from '../shareKit'
import { Sheet, Skeleton } from '../social/ui'
import { celebrate, PASTEL, tick, type Pastel } from '../study/play'
import { STUDY_PATH } from '../study/studyApi'
import { payPath, PLANS_PATH, PLANS_SINCE, plansApi, type PlanState } from './plansApi'

const TONE: Record<PlanId, Pastel> = { pro: 'mint', starter: 'sky', exam: 'butter' }
const day = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' })
const h1 = cn('text-[40px] leading-[1.05] tracking-tight text-rh-ink sm:text-[56px]', displayFont)
const lime = 'flex h-14 w-full items-center justify-center gap-2 rounded-full bg-[#00cd0f] text-base font-semibold text-[rgb(11_19_18)] transition active:scale-[0.98] disabled:opacity-50'

/** The plans, one picked. */
function Picker({ onSale, patients, value, onPick }: { onSale: PlanId[]; patients: boolean; value: PlanId; onPick: (id: PlanId) => void }) {
  const reduce = useReducedMotion()
  return (
    <div role="radiogroup" aria-label="Plans" className="space-y-3">
      {onSale.map((id) => {
        const plan = LEARN_PLANS[id]
        const on = id === value
        // Patients are listed once students can open some
        const points = plan.points.filter((p) => patients || !p.includes('patient'))
        return (
          <motion.button
            key={id}
            type="button"
            role="radio"
            aria-checked={on}
            whileTap={reduce ? undefined : { scale: 0.985 }}
            onClick={() => {
              tick()
              onPick(id)
            }}
            className={cn('block w-full rounded-[2rem] p-5 text-left transition-colors sm:p-6', on ? PASTEL[TONE[id]] : 'learn-raise bg-white text-rh-ink shadow-soft')}
          >
            <span className="flex items-start justify-between gap-4">
              <span>
                <span className={cn('block text-[26px] leading-8 tracking-tight', displayFont)}>{plan.name}</span>
                <span className="mt-0.5 block text-[15px] leading-5 opacity-70">{plan.line}</span>
              </span>
              <span className="shrink-0 text-right">
                <span className={cn('block text-[26px] leading-8 tracking-tight tabular-nums', displayFont)}>{naira(plan.priceKobo)}</span>
                <span className="block text-sm opacity-70">{plan.per}</span>
              </span>
            </span>
            {on && (
              <motion.span initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-4 block space-y-2">
                {points.map((p) => (
                  <span key={p} className="flex gap-2.5 text-[15px] leading-6">
                    <Check className="mt-1.5 h-3.5 w-3.5 shrink-0" /> {p}
                  </span>
                ))}
              </motion.span>
            )}
          </motion.button>
        )
      })}
    </div>
  )
}

/** How much AI is left, in one bar. */
export function AiLeft({ state, className }: { state: Extract<PlanState, { signedIn: true }>; className?: string }) {
  if (state.team) return null
  const pass = state.passes[0]
  const credits = state.passes.length ? state.passes.reduce((n, p) => n + p.credits, 0) : state.free.credits
  const left = state.passes.length ? state.passes.reduce((n, p) => n + p.left, 0) : state.free.left
  const pct = Math.round((left / credits) * 100)
  return (
    <Link href={PLANS_PATH} className={cn('block rounded-3xl learn-raise bg-white p-5 shadow-soft transition active:scale-[0.99]', className)}>
      <span className="flex items-center justify-between gap-4">
        <span className="flex items-center gap-2 text-base font-semibold text-rh-ink">
          {pass ? `${LEARN_PLANS[pass.plan].name} until ${day(pass.endsAt)}` : 'Free plan'} {!pass && <NewTag since={PLANS_SINCE} />}
        </span>
        <span className="flex items-center gap-2 text-sm font-semibold text-rh-ink">
          {pass ? 'Add time' : 'See plans'} <ArrowRight className="h-3.5 w-3.5" />
        </span>
      </span>
      <span className="mt-3 block h-2 overflow-hidden rounded-full bg-rh-ink/10" role="img" aria-label={`${pct}% of your AI is left`}>
        <span className="block h-full rounded-full bg-rh-lime" style={{ width: `${pct}%` }} />
      </span>
      <span className="mt-2 block text-sm text-rh-ink/60">{pct}% of your AI left{pass ? '' : ' this month'}</span>
    </Link>
  )
}

export function PlansPage() {
  const state = useQuery(plansApi.state, {})
  const checkout = useAction(plansApi.checkout)
  const [picked, setPicked] = useState<PlanId>('pro')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [sheet, setSheet] = useState<'ask' | 'why' | null>(null)
  const plan = LEARN_PLANS[picked]
  const pay = async () => {
    setBusy(true)
    try {
      const { url } = await checkout({ plan: picked, ...(email.trim() ? { email } : {}), returnOrigin: window.location.origin })
      window.location.assign(url)
    } catch (err) {
      toast.error(errorMessage(err, 'We couldn’t start the payment. Try again.'))
      setBusy(false)
    }
  }
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-20 pt-8 sm:px-6 sm:pt-14">
      <h1 className={h1}>More time with your notes</h1>
      <p className="mt-3 max-w-md text-base leading-7 text-rh-ink/65">Pay once. Nothing renews by itself, and everything you make stays yours.</p>
      {state === undefined ? (
        <div className="mt-7 space-y-3">
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-28 rounded-[2rem]" />
          ))}
        </div>
      ) : (
        <>
          {state.signedIn && state.passes.length > 0 && <AiLeft state={state} className="mt-6" />}
          <div className="mt-7">
            <Picker onSale={state.onSale} patients={state.patients} value={picked} onPick={setPicked} />
          </div>
          <p className="mt-4 rounded-3xl border border-rh-ink/10 px-5 py-4 text-[15px] leading-6 text-rh-ink/65">
            <span className="font-semibold text-rh-ink">Free:</span> {FREE_EXAMPLE.toLowerCase()}. Studying what you’ve made never runs out.
          </p>
          {state.signedIn ? (
            <div className="mt-6">
              {state.needEmail && (
                <label className="mb-4 block text-sm font-semibold text-rh-ink">
                  Email for the receipt
                  <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={cn(fieldClass, 'mt-2 w-full font-normal')} />
                </label>
              )}
              <button type="button" disabled={busy || (state.needEmail && !email.includes('@'))} onClick={() => void pay()} className={lime}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Get {plan.name} for {naira(plan.priceKobo)}
              </button>
              <p className="mt-2.5 text-center text-sm text-rh-ink/55">Card, bank transfer or USSD, through Paystack.</p>
            </div>
          ) : (
            <Link href={learnSignUpHref(PLANS_PATH)} className={cn(lime, 'mt-6')}>
              Join free first <ArrowRight className="h-4 w-4" />
            </Link>
          )}
          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            {state.signedIn && (
              <button type="button" onClick={() => setSheet('ask')} className={cn(pillOutline, 'h-12')}>
                <Users className="h-4 w-4" /> Ask a parent to pay
              </button>
            )}
            <button type="button" onClick={() => setSheet('why')} className={cn(pillOutline, 'h-12')}>
              <Info className="h-4 w-4" /> Why isn’t it free?
            </button>
          </div>
        </>
      )}
      <AskSheet open={sheet === 'ask'} plan={picked} onClose={() => setSheet(null)} />
      <WhySheet open={sheet === 'why'} onClose={() => setSheet(null)} />
    </main>
  )
}

/** A ready message with the learner's own pay link. */
function AskSheet({ open, plan, onClose }: { open: boolean; plan: PlanId; onClose: () => void }) {
  const getLink = useAction(plansApi.myPayLink)
  const [code, setCode] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState(false)
  const [canShare, setCanShare] = useState(false)
  useEffect(() => setCanShare(typeof navigator.share === 'function'), [])
  useEffect(() => {
    if (!open || code) return
    setFailed(false)
    getLink({})
      .then((r) => setCode(r.code))
      .catch(() => setFailed(true))
  }, [open, code, getLink])
  const text = askMessage(LEARN_PLANS[plan])
  const url = code ? learnShareUrl(payPath(code, plan)) : ''
  const full = `${text} ${url}`
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(full)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Couldn’t copy. Press and hold the message instead.')
    }
  }
  const off = !code && 'pointer-events-none opacity-50'
  return (
    <Sheet open={open} onClose={onClose} title="Ask a parent to pay">
      <div className="rounded-3xl rounded-bl-lg bg-rh-cream p-5">
        <p className="select-text text-[15px] leading-6 text-rh-ink">{text}</p>
        <p className="mt-2 select-text break-all text-sm leading-5 text-rh-ink/55">{failed ? 'The link didn’t load. Close this and try again.' : url || 'Making your link…'}</p>
      </div>
      <a href={`https://wa.me/?text=${encodeURIComponent(full)}`} target="_blank" rel="noopener noreferrer" aria-disabled={!code} className={cn(lime, 'mt-4', off)}>
        <WhatsApp className="h-5 w-5" /> Send on WhatsApp
      </a>
      <div className={cn('mt-2 grid gap-2', canShare ? 'grid-cols-3' : 'grid-cols-2')}>
        <button type="button" disabled={!code} onClick={() => void copy()} className={cn(pillOutline, 'h-12 px-2 text-sm')}>
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? 'Copied' : 'Copy'}
        </button>
        {canShare && (
          <button type="button" disabled={!code} onClick={() => void navigator.share({ text, url }).catch(() => undefined)} className={cn(pillOutline, 'h-12 px-2 text-sm')}>
            <Share2 className="h-4 w-4" /> Share
          </button>
        )}
        <a href={`mailto:?subject=${encodeURIComponent('Could you pay for my study plan?')}&body=${encodeURIComponent(full)}`} className={cn(pillOutline, 'h-12 px-2 text-sm', off)}>
          <Mail className="h-4 w-4" /> Email
        </a>
      </div>
      <p className="mt-4 text-sm leading-5 text-rh-ink/55">They don’t need an account. They see your first name and the plans, and we tell you when it’s paid.</p>
    </Sheet>
  )
}

const WHY: { icon: typeof Gift; tone: Pastel; title: string; text: string }[] = [
  { icon: Smartphone, tone: 'sky', title: 'Every study set costs us money', text: 'We pay, in dollars, each time AI reads your notes, writes a test or records a podcast.' },
  { icon: Gift, tone: 'butter', title: 'You can still study for free', text: `${FREE_EXAMPLE}. Going over what you’ve made is always free.` },
  { icon: Heart, tone: 'peach', title: 'Plans keep it going', text: 'They pay for the AI, and for building more of Rehabify Learn.' },
]
function WhySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Why isn’t it free?">
      <ul className="space-y-5 pt-2">
        {WHY.map(({ icon: Icon, tone, title, text }) => (
          <li key={title} className="flex gap-4">
            <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl', PASTEL[tone])}>
              <Icon className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-base font-semibold text-rh-ink">{title}</span>
              <span className="mt-0.5 block text-[15px] leading-6 text-rh-ink/65">{text}</span>
            </span>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onClose} className={cn(pillInk, 'mt-6 h-12 w-full')}>
        Back to the plans
      </button>
    </Sheet>
  )
}

/** What a parent sees from the link. No account needed. */
export function PayPage({ code }: { code: string }) {
  const link = useQuery(plansApi.payLink, { code })
  const checkout = useAction(plansApi.checkout)
  const asked = useSearchParams().get('plan')
  const [choice, setChoice] = useState<PlanId | null>(isPlanId(asked) ? asked : null)
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  if (link === undefined) return <Middle><Skeleton className="h-96 w-full rounded-[2rem]" /></Middle>
  if (link === null) return <Middle><p className="text-center text-base leading-7 text-rh-ink/65">This link doesn’t work any more. Ask them to send you a new one.</p></Middle>
  const picked = choice && link.onSale.includes(choice) ? choice : 'pro'
  const plan = LEARN_PLANS[picked]
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-20 pt-8 sm:px-6 sm:pt-14">
      <h1 className={h1}>Help {link.firstName} study</h1>
      <p className="mt-3 max-w-lg text-base leading-7 text-rh-ink/65">
        {link.firstName} is using Rehabify Learn to study physiotherapy. It turns lecture notes into flashcards, practice tests and podcasts, with a tutor to ask. You pay once, and nothing renews by itself.
      </p>
      <div className="mt-7">
        <Picker onSale={link.onSale} patients={link.patients} value={picked} onPick={setChoice} />
      </div>
      <form
        className="mt-6"
        onSubmit={(e) => {
          e.preventDefault()
          setBusy(true)
          checkout({ plan: picked, code, email, returnOrigin: window.location.origin })
            .then(({ url }) => window.location.assign(url))
            .catch((err) => {
              toast.error(errorMessage(err, 'We couldn’t start the payment. Try again.'))
              setBusy(false)
            })
        }}
      >
        <label className="block text-sm font-semibold text-rh-ink">
          Your email, for the receipt
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={cn(fieldClass, 'mt-2 w-full text-base font-normal')} />
        </label>
        <button type="submit" disabled={busy} className={cn(lime, 'mt-4')}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Pay {naira(plan.priceKobo)}
        </button>
        <p className="mt-2.5 text-center text-sm text-rh-ink/55">Card, bank transfer or USSD, through Paystack.</p>
      </form>
    </main>
  )
}

const Middle = ({ children }: { children: ReactNode }) => <main className="mx-auto flex min-h-[70dvh] w-full max-w-lg flex-col justify-center px-4 py-12">{children}</main>

/** Back from Paystack: Paystack itself is asked whether it was paid. */
export function PaidPage() {
  const reference = useSearchParams().get('reference') ?? ''
  const confirm = useAction(plansApi.confirm)
  const [result, setResult] = useState<Awaited<ReturnType<typeof confirm>> | null>(null)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let gone = false
    let timer = 0
    confirm({ reference })
      .catch(() => ({ ok: false as const, reason: 'pending' }))
      .then((r) => {
        if (gone) return
        // A bank transfer can take a minute to show
        if (!r.ok && r.reason === 'pending' && tries < 12) timer = window.setTimeout(() => setTries((n) => n + 1), 5000)
        else {
          setResult(r)
          if (r.ok) celebrate(true)
        }
      })
    return () => {
      gone = true
      window.clearTimeout(timer)
    }
  }, [reference, confirm, tries])
  if (!result)
    return (
      <Middle>
        <Loader2 className="mx-auto h-8 w-8 animate-spin text-rh-ink" />
        <p className="mt-5 text-center text-base leading-7 text-rh-ink/65">Checking your payment. This can take a minute.</p>
      </Middle>
    )
  if (result.ok) {
    const plan = LEARN_PLANS[result.plan]
    return (
      <Middle>
        <div className={cn('rounded-[2.25rem] p-7 sm:p-9', PASTEL.mint)}>
          <Check className="h-8 w-8" />
          <h1 className={cn('mt-5 text-[36px] leading-[1.08] tracking-tight sm:text-[44px]', displayFont)}>{result.byLink ? `${result.firstName} has ${plan.name}` : `${plan.name} is yours`}</h1>
          <p className="mt-3 text-base leading-7 opacity-75">{result.byLink ? `Thank you. We’ve told ${result.firstName}, and it lasts until ${day(result.endsAt)}.` : `It lasts until ${day(result.endsAt)}. Start with your next lecture.`}</p>
          {!result.byLink && (
            <Link href={STUDY_PATH} className="mt-6 inline-flex h-14 items-center gap-2 rounded-full learn-fixed-dark bg-[rgb(11_19_18)] px-7 text-[15px] font-semibold text-white">
              Start studying <ArrowRight className="h-4 w-4" />
            </Link>
          )}
        </div>
      </Middle>
    )
  }
  const failed = result.reason === 'failed'
  return (
    <Middle>
      <h1 className={cn('text-[34px] leading-[1.1] tracking-tight text-rh-ink', displayFont)}>{failed ? 'That payment didn’t go through' : result.reason === 'not_found' ? 'We can’t find that payment' : 'We’re still waiting for your payment'}</h1>
      <p className="mt-3 text-base leading-7 text-rh-ink/65">{failed ? 'You can try again.' : 'If money left your account, don’t pay again. It can take a little while to reach us, and the plan starts by itself when it does. If it hasn’t started in an hour, message us.'}</p>
      <Link href={PLANS_PATH} className={cn(pillInk, 'mt-6 h-12 w-full')}>
        Back to the plans
      </Link>
    </Middle>
  )
}
