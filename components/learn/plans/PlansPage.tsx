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
import { ArrowRight, Bone, CalendarDays, Check, Copy, Gift, Headphones, Heart, Info, Layers, Loader2, Mail, MessageCircle, Pencil, Repeat, Share2, Smartphone, Stethoscope, Users, WhatsApp } from '@/components/icons'
import { errorMessage } from '@/components/partners/portal/shared'
import { amount, askMessage, FREE_EXAMPLE, FREE_MIX, isPlanId, LEARN_PLANS, naira, type Mix, type PlanId } from '@/lib/learn/plans'
import { cn } from '@/lib/utils'
import { learnSignUpHref } from '../platform/learnApi'
import { displayFont, fieldClass, pillInk, pillOutline } from '../shared'
import { learnShareUrl } from '../shareKit'
import { Sheet, Skeleton } from '../social/ui'
import { celebrate, PASTEL, tick, type Pastel } from '../study/play'
import { STUDY_PATH } from '../study/studyApi'
import { AiLeft, day } from './AiLeft'
import { payPath, PLANS_PATH, plansApi } from './plansApi'

const TONE: Record<PlanId, Pastel> = { pro: 'mint', starter: 'sky', exam: 'butter' }
const h1 = cn('text-[40px] leading-[1.05] tracking-tight text-rh-ink sm:text-[56px]', displayFont)
const lime = 'flex h-14 w-full items-center justify-center gap-2 rounded-full bg-[#00cd0f] text-base font-semibold text-[rgb(11_19_18)] transition active:scale-[0.98] disabled:opacity-50'

/** What a plan comes to, item by item (`short`: amounts only on a phone, so paying isn't far down). Patients are listed once students can open some. */
function Gets({ mix, patients, body, short }: { mix: Mix; patients: boolean; body: string; short: boolean }) {
  const rows = [
    { icon: Layers, n: amount(mix.sets, 'study set'), text: 'Flashcards, a quiz and short notes from a lecture' },
    { icon: Headphones, n: amount(mix.podcasts, 'podcast'), text: 'Your notes talked through, and you can ask the hosts' },
    { icon: MessageCircle, n: amount(mix.questions, 'tutor question'), text: 'Answers from your own notes' },
    ...(patients ? [{ icon: Bone, n: body, text: 'Work out what’s wrong, and how to treat it' }] : []),
  ]
  return (
    <span className={cn('mt-5 block', short ? 'space-y-1.5 sm:space-y-3.5' : 'space-y-3.5')}>
      {rows.map(({ icon: Icon, n, text }) => (
        <span key={n} className="flex gap-3">
          <Icon className="mt-1 h-4 w-4 shrink-0" />
          <span>
            <span className="block text-base font-semibold leading-6">{n}</span>
            <span className={cn('text-sm leading-5 opacity-65', short ? 'hidden sm:block' : 'block')}>{text}</span>
          </span>
        </span>
      ))}
    </span>
  )
}

/** The plans, one picked, each showing everything it comes with. */
function Picker({ onSale, patients, value, onPick, free }: { onSale: PlanId[]; patients: boolean; value: PlanId; onPick: (id: PlanId) => void; free?: boolean }) {
  const reduce = useReducedMotion()
  const card = 'block h-full w-full rounded-[2rem] p-5 text-left sm:p-6'
  const name = cn('block text-[28px] leading-8 tracking-tight', displayFont)
  const wide = onSale.length + (free ? 1 : 0)
  return (
    <div role="radiogroup" aria-label="Plans" className={cn('grid gap-3', wide === 2 ? 'sm:grid-cols-2' : wide === 3 ? 'lg:grid-cols-3' : 'sm:grid-cols-2 lg:grid-cols-4')}>
      {onSale.map((id) => {
        const plan = LEARN_PLANS[id]
        const on = id === value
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
            className={cn(card, 'flex flex-col transition-colors', on ? PASTEL[TONE[id]] : 'learn-raise bg-white text-rh-ink shadow-soft')}
          >
            <span className="flex items-start justify-between gap-3">
              <span className={name}>{plan.name}</span>
              <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full', on ? 'bg-[#00cd0f] text-[rgb(11_19_18)]' : 'border-2 border-rh-ink/20')}>{on && <Check className="h-3.5 w-3.5" />}</span>
            </span>
            <span className={cn('mt-3 block text-[34px] leading-10 tracking-tight', displayFont)}>{naira(plan.priceKobo)}</span>
            <span className="block text-[15px] leading-6 opacity-70">{plan.per}</span>
            <span className="mt-2 block text-[15px] font-semibold leading-5">{plan.line}</span>
            <Gets mix={plan.mix} patients={patients} body="Every patient on the 3D body" short={!on} />
          </motion.button>
        )
      })}
      {free && (
        <div className={cn(card, 'border border-rh-ink/10 text-rh-ink')}>
          <span className={name}>Free</span>
          <span className={cn('mt-3 block text-[34px] leading-10 tracking-tight', displayFont)}>₦0</span>
          <span className="block text-[15px] leading-6 opacity-70">starts again every month</span>
          <Gets mix={FREE_MIX} patients={patients} body="The first patient in each area" short />
        </div>
      )}
    </div>
  )
}

const EVERYONE: { icon: typeof Gift; tone: Pastel; title: string; text: string }[] = [
  { icon: Repeat, tone: 'mint', title: 'Everything you’ve made', text: 'Go over it as often as you like. That never runs out.' },
  { icon: Pencil, tone: 'peach', title: 'Lessons and written tests', text: 'Learn a set step by step, then write answers and get them marked.' },
  { icon: CalendarDays, tone: 'butter', title: 'An exam plan', text: 'Give us the date and get one short list a day.' },
  { icon: Stethoscope, tone: 'sky', title: 'Patient simulations', text: 'Talk to a patient, examine them and choose their exercises.' },
]
/** What nobody has to pay for, and how the amounts work. */
function Everyone() {
  return (
    <section className="mt-14">
      <h2 className={cn('text-[28px] leading-tight tracking-tight text-rh-ink sm:text-[36px]', displayFont)}>In every plan, free too</h2>
      <ul className="mt-6 grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {EVERYONE.map(({ icon: Icon, tone, title, text }) => (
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
      <p className="mt-8 max-w-2xl text-[15px] leading-6 text-rh-ink/60">
        The amounts are a guide. Everything AI makes shares one allowance, lessons, marking and calls with Gama too, so you can make fewer podcasts and ask more questions. Paid courses are separate.
      </p>
    </section>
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
    <main className="mx-auto w-full max-w-5xl px-4 pb-20 pt-8 sm:px-6 sm:pt-14">
      <h1 className={h1}>Pick how much you’ll study</h1>
      <p className="mt-3 max-w-md text-base leading-7 text-rh-ink/65">Pay once. Nothing renews by itself, and everything you make stays yours.</p>
      {state === undefined ? (
        <div className="mt-7 grid gap-3 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-96 rounded-[2rem]" />
          ))}
        </div>
      ) : (
        <>
          {state.signedIn && <AiLeft state={state} here className="mt-6" />}
          <div className="mt-7">
            <Picker free onSale={state.onSale} patients={state.patients} value={picked} onPick={setPicked} />
          </div>
          <div className="mx-auto max-w-xl">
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
              Join free, then get {plan.name} <ArrowRight className="h-4 w-4" />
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
          </div>
          <Everyone />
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
