'use client'

import Link from 'next/link'
import { useState, type ComponentType, type ReactNode } from 'react'
import { Info } from '@/components/icons'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

/**
 * Building blocks for the admin dashboard (cards, stat tiles, badges, buttons). Ink and Rehabify
 * green, flat: no teal, no gradients, no glows. Brand tokens live in app/globals.css.
 */

export function formatNaira(amount: number) {
  return `₦${Math.round(amount).toLocaleString('en-NG')}`
}

/** The one main action on a screen. */
export const primaryButtonClass =
  'rounded-xl bg-rh-lime text-rh-ink shadow-sm hover:bg-rh-lime-deep active:scale-[0.98] transition dark:bg-rh-lime dark:text-rh-ink dark:hover:bg-rh-lime-deep'

/** Secondary actions next to a primary one. */
export const softButtonClass =
  'rounded-xl border-0 bg-rh-honeydew text-rh-ink hover:bg-[#e2f7d8] active:scale-[0.98] transition dark:bg-white/[0.06] dark:text-white dark:hover:bg-white/[0.1]'

const PLAIN_BUTTON =
  'inline-flex h-10 shrink-0 items-center justify-center whitespace-nowrap px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-lime disabled:pointer-events-none disabled:opacity-50'
/** The two above for a plain <button>, which has no layout of its own (<Button> brings it). */
export const plainPrimaryButtonClass = `${PLAIN_BUTTON} ${primaryButtonClass}`
export const plainSoftButtonClass = `${PLAIN_BUTTON} ${softButtonClass}`

export const cardClass =
  'rounded-2xl border border-black/[0.04] bg-white shadow-soft dark:border-white/[0.06] dark:bg-rh-ink-2 dark:shadow-none'

/** Page width and vertical rhythm. The shell provides the outer padding. */
export function PageContainer({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mx-auto w-full max-w-6xl space-y-6', className)}>{children}</div>
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  eyebrow?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-rh-ink dark:text-rh-lime">{eyebrow}</p>
        )}
        <h1 className="text-2xl font-semibold tracking-tight text-rh-ink dark:text-white sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/**
 * A small "i" that explains a number or a setting in plain words. Opens on hover with a mouse, and
 * on tap or Enter/Space everywhere else (phones have no hover); Escape or a tap outside closes it.
 */
export function InfoTip({
  children,
  label = 'What does this mean?',
  side = 'top',
  className,
}: {
  children: ReactNode
  label?: string
  side?: 'top' | 'bottom' | 'left' | 'right'
  className?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onPointerEnter={(event) => event.pointerType === 'mouse' && setOpen(true)}
          onPointerLeave={(event) => event.pointerType === 'mouse' && setOpen(false)}
          onClick={(event) => {
            // Inside a link or a clickable row, the tip mustn't trigger the parent too
            event.preventDefault()
            event.stopPropagation()
            setOpen((o) => !o)
          }}
          className={cn(
            'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full align-middle text-neutral-400 transition-colors hover:text-rh-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-lime dark:text-neutral-500 dark:hover:text-white',
            className
          )}
        >
          <Info className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side={side}
        sideOffset={6}
        onOpenAutoFocus={(event) => event.preventDefault()}
        className="w-auto max-w-[min(20rem,calc(100vw-2rem))] space-y-1.5 rounded-2xl border border-black/[0.06] bg-white px-3.5 py-2.5 text-[13px] font-normal leading-relaxed text-neutral-600 shadow-lift dark:border-white/10 dark:bg-rh-ink-2 dark:text-neutral-300"
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}

export function Panel({
  title,
  description,
  info,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode
  description?: ReactNode
  /** An "i" next to the title that explains the panel */
  info?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <section className={cn(cardClass, 'overflow-hidden', className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 pb-1 pt-4">
          <div className="min-w-0">
            {title && (
              <h2 className="text-[15px] font-semibold tracking-tight text-rh-ink dark:text-white">
                {title}
                {info && <InfoTip className="ml-1">{info}</InfoTip>}
              </h2>
            )}
            {description && <p className="text-xs text-neutral-500 dark:text-neutral-400">{description}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn(bodyClassName)}>{children}</div>
    </section>
  )
}

const toneChip = {
  teal: 'bg-rh-honeydew text-rh-ink dark:bg-white/[0.06] dark:text-rh-lime',
  mint: 'bg-rh-honeydew text-[#047857] dark:bg-white/[0.06] dark:text-rh-lime',
  peach: 'bg-rh-peach text-[#b4690e] dark:bg-white/[0.06] dark:text-amber-300',
  rose: 'bg-rh-blush text-[#be3a5f] dark:bg-white/[0.06] dark:text-rose-300',
  neutral: 'bg-neutral-100 text-neutral-600 dark:bg-white/[0.06] dark:text-neutral-300',
} as const

export type Tone = keyof typeof toneChip

/** Small rounded square with an icon, tinted with one of the brand colours. */
export function IconChip({ icon: Icon, tone = 'teal', className }: { icon: ComponentType<{ className?: string }>; tone?: Tone; className?: string }) {
  return (
    <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', toneChip[tone], className)}>
      <Icon className="h-[18px] w-[18px]" />
    </span>
  )
}

export function StatTile({
  label,
  value,
  hint,
  info,
  href,
  icon,
  tone = 'teal',
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
  /** An "i" next to the label that says what the number counts */
  info?: ReactNode
  href?: string
  icon?: ComponentType<{ className?: string }>
  tone?: Tone | 'attention' | 'default'
}) {
  const chipTone: Tone = tone === 'attention' ? 'peach' : tone === 'default' ? 'teal' : tone
  const body = (
    <div
      className={cn(
        cardClass,
        'h-full p-4 transition-all sm:p-5',
        href && 'hover:-translate-y-0.5 hover:shadow-lift',
        tone === 'attention' && 'ring-1 ring-amber-300/70 dark:ring-amber-500/30'
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-neutral-500 dark:text-neutral-400">
          {label}
          {info && (
            <InfoTip label={`What "${label}" counts`} className="ml-0.5">
              {info}
            </InfoTip>
          )}
        </p>
        {icon && <IconChip icon={icon} tone={chipTone} className="h-8 w-8 rounded-lg" />}
      </div>
      <p className="mt-2 break-words text-2xl font-semibold tabular-nums tracking-tight text-rh-ink dark:text-white sm:text-[28px]">
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">{hint}</p>}
    </div>
  )
  return href ? (
    <Link href={href} className="block rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-rh-lime">
      {body}
    </Link>
  ) : (
    body
  )
}

const badgeTones = {
  neutral: 'bg-neutral-100 text-neutral-700 dark:bg-white/[0.07] dark:text-neutral-300',
  teal: 'bg-rh-honeydew text-rh-ink dark:bg-white/[0.06] dark:text-rh-lime',
  green: 'bg-rh-honeydew text-[#047857] dark:bg-white/[0.06] dark:text-rh-lime',
  amber: 'bg-rh-peach text-[#b4690e] dark:bg-white/[0.06] dark:text-amber-300',
  red: 'bg-rh-blush text-[#be123c] dark:bg-white/[0.06] dark:text-rose-300',
} as const

export function StatusBadge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: keyof typeof badgeTones
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium leading-4',
        badgeTones[tone],
        className
      )}
    >
      {children}
    </span>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      {icon && (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rh-cream text-rh-ink dark:bg-white/[0.05] dark:text-rh-lime [&_svg]:h-6 [&_svg]:w-6">
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold text-rh-ink dark:text-white">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-neutral-500 dark:text-neutral-400">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

/** A row of a list inside a Panel; pass `href` to make it a link. */
export const listRowClass =
  'flex items-center gap-3 px-5 py-3 transition-colors hover:bg-rh-canvas dark:hover:bg-white/[0.03]'
