'use client'

/**
 * Settings over whatever page they're on (Learn's layout). A computer shows the sections beside
 * the open one; a phone shows the list first, then one section at a time. `?settings=usage` opens
 * it from a link.
 */

import { useEffect, useRef, useState, type ComponentType } from 'react'
import { createPortal } from 'react-dom'
import { usePathname } from 'next/navigation'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ArrowLeft, ChevronRight, CreditCard, FolderOpen, ShieldCheck, SlidersHorizontal, User, X, Zap } from '@/components/icons'
import { cn } from '@/lib/utils'
import { useLearnerIdentity } from '../platform/identity'
import { displayFont } from '../shared'
import { PASTEL, type Pastel } from '../study/play'
import { Account, Data, Notes, Plan, Preferences, Usage } from './sections'
import { isSection, onOpenSettings, SECTIONS, type Section } from './settingsApi'

const ABOUT: Record<Section, { label: string; sub: string; icon: ComponentType<{ className?: string }>; tone: Pastel; body: ComponentType<{ close: () => void; go: (section: Section) => void }> }> = {
  account: { label: 'Account', sub: 'Who you are on Learn, and how you sign in.', icon: User, tone: 'peach', body: Account },
  preferences: { label: 'Preferences', sub: 'How Learn looks, sounds and plans your day.', icon: SlidersHorizontal, tone: 'sky', body: Preferences },
  plan: { label: 'Plan', sub: 'What you have now, and what you’ve paid.', icon: CreditCard, tone: 'lilac', body: Plan },
  usage: { label: 'Usage', sub: 'How much of your AI you’ve used, and when it starts again.', icon: Zap, tone: 'butter', body: Usage },
  notes: { label: 'Your notes', sub: 'Everything you’ve added. Only you can see it.', icon: FolderOpen, tone: 'mint', body: Notes },
  data: { label: 'Privacy and data', sub: 'What’s yours, and how to delete it.', icon: ShieldCheck, tone: 'sky', body: Data },
}

export function SettingsWindow() {
  const identity = useLearnerIdentity()
  const signedIn = Boolean(identity?.signedIn)
  const [open, setOpen] = useState(false)
  // null: the list, on a phone
  const [section, setSection] = useState<Section | null>(null)
  const [mounted, setMounted] = useState(false)
  const path = usePathname()
  const reduce = useReducedMotion()
  const panel = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const close = () => setOpen(false)

  useEffect(() => {
    setMounted(true)
    const asked = new URLSearchParams(window.location.search).get('settings')
    if (isSection(asked)) {
      setSection(asked)
      setOpen(true)
    }
    return onOpenSettings((next) => {
      setSection(next)
      setOpen(true)
    })
  }, [])
  // Moving to another page closes it, but the page it opened on (from a link) doesn't
  const lastPath = useRef(path)
  useEffect(() => {
    if (lastPath.current !== path) setOpen(false)
    lastPath.current = path
  }, [path])
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0
  }, [section])

  const show = open && signedIn
  useEffect(() => {
    if (!show) return
    const before = document.activeElement as HTMLElement | null
    const { overflow, paddingRight } = document.body.style
    const scrollbar = window.innerWidth - document.documentElement.clientWidth
    document.body.style.overflow = 'hidden'
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`
    const onKey = (e: KeyboardEvent) => {
      // "Delete your account?" opens over this, and has its own Escape and Tab
      if (document.querySelector('[role="alertdialog"]')) return
      if (e.key === 'Escape') return setOpen(false)
      if (e.key !== 'Tab') return
      const stops = [...(panel.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input') ?? [])].filter((el) => el.offsetParent !== null)
      const edge = e.shiftKey ? stops[0] : stops[stops.length - 1]
      if (document.activeElement === edge || !panel.current?.contains(document.activeElement)) {
        e.preventDefault()
        stops[e.shiftKey ? stops.length - 1 : 0]?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    const focus = window.setTimeout(() => panel.current?.focus({ preventScroll: true }), 30)
    return () => {
      window.clearTimeout(focus)
      document.removeEventListener('keydown', onKey)
      Object.assign(document.body.style, { overflow, paddingRight })
      before?.focus?.({ preventScroll: true })
    }
  }, [show])

  if (!mounted) return null
  const phone = window.matchMedia('(max-width: 767px)').matches
  const away = reduce ? { opacity: 0 } : phone ? { y: '100%' } : { y: 20, opacity: 0 }
  const shown = section ?? 'account'
  const { label, sub, body: Body } = ABOUT[shown]

  return createPortal(
    <AnimatePresence>
      {show && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center [-webkit-tap-highlight-color:transparent] md:items-center md:p-6">
          <motion.div aria-hidden onClick={close} className="absolute inset-0 bg-[rgb(3_8_7/0.55)]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
          <motion.div
            ref={panel}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Settings"
            className="relative flex h-full w-full overflow-hidden bg-learn-page text-rh-ink shadow-2xl outline-none md:h-[min(660px,100%)] md:max-w-[920px] md:rounded-[2rem]"
            initial={away}
            animate={reduce ? { opacity: 1 } : { y: 0, opacity: 1 }}
            exit={away}
            transition={phone ? { type: 'tween', duration: 0.3, ease: [0.32, 0.72, 0, 1] } : { type: 'spring', stiffness: 420, damping: 36 }}
          >
            <nav aria-label="Settings" className={cn('w-full shrink-0 overflow-y-auto px-4 pb-10 pt-4 md:block md:w-64 md:border-r md:border-rh-ink/[0.07] md:px-4 md:pt-6', section && 'hidden')}>
              <div className="flex h-11 items-center justify-between md:px-2">
                <h2 className={cn('text-[30px] leading-none tracking-tight md:text-[26px]', displayFont)}>Settings</h2>
                <CloseButton onClick={close} className="md:hidden" />
              </div>
              <ul className="mt-5 grid gap-2 md:gap-1">
                {SECTIONS.map((id) => {
                  const { label, icon: Icon, tone } = ABOUT[id]
                  const on = id === shown
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        aria-current={on ? 'true' : undefined}
                        onClick={() => setSection(id)}
                        className={cn(
                          'flex h-16 w-full items-center gap-3.5 rounded-3xl bg-white px-3 text-left text-[17px] font-semibold shadow-soft transition active:scale-[0.99] md:h-12 md:rounded-2xl md:px-2 md:text-[15px] md:shadow-none',
                          on ? 'md:bg-rh-ink/[0.08]' : 'md:bg-transparent md:hover:bg-rh-ink/[0.04]'
                        )}
                      >
                        <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl md:h-8 md:w-8 md:rounded-xl', PASTEL[tone])}>
                          <Icon className="h-4 w-4 md:h-3.5 md:w-3.5" />
                        </span>
                        <span className="flex-1">{label}</span>
                        <ChevronRight className="mr-1 h-4 w-4 text-rh-ink/35 md:hidden" />
                      </button>
                    </li>
                  )
                })}
              </ul>
            </nav>

            <section aria-labelledby="learn-settings-title" className={cn('min-w-0 flex-1 flex-col md:flex', section ? 'flex' : 'hidden')}>
              <div className="flex h-[60px] shrink-0 items-center justify-between px-4 md:h-auto md:justify-end md:px-5 md:pt-5">
                <button type="button" onClick={() => setSection(null)} className="-ml-1 flex h-11 items-center gap-2 rounded-full px-1 text-[15px] font-semibold md:hidden">
                  <ArrowLeft className="h-4 w-4" /> Settings
                </button>
                <CloseButton onClick={close} />
              </div>
              <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(2.5rem+env(safe-area-inset-bottom))] md:-mt-10 md:px-8 md:pt-0">
                <h3 id="learn-settings-title" className={cn('pr-14 text-[32px] leading-tight tracking-tight md:text-[30px]', displayFont)}>{label}</h3>
                <p className="mt-1 pr-6 text-[15px] leading-6 text-rh-ink/60">{sub}</p>
                <div className="mt-6 grid gap-3">
                  <Body close={close} go={setSection} />
                </div>
              </div>
            </section>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  )
}

function CloseButton({ onClick, className }: { onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label="Close settings" className={cn('relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-rh-ink/60 transition hover:bg-rh-ink/[0.06] hover:text-rh-ink', className)}>
      <X className="h-4 w-4" />
    </button>
  )
}
