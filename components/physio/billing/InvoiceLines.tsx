'use client'

/**
 * The lines of a physio's payment request (owner, 22 Dec 2026): what it's for, how many sessions
 * and the price of one, so a course of 10 sessions is one line (10 × ₦20,000 = ₦200,000), with an
 * optional package discount. Your usual price for each kind of line is remembered on this device.
 * Used by Billing › Request payment (CreateInvoiceModal) and the patient record's Request payment.
 */

import { Plus, Trash2 } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { fieldClass, formatNaira } from '@/components/physio/ui'
import { SESSION_TAGS_SINCE, SessionTagPill } from '@/components/sessions/SessionTag'
import { NewTag } from '@/components/common/NewTag'
import { cn } from '@/lib/utils'

export type InvoiceLine = { description: string; sessions: string; amount: string }

export const MAX_SESSIONS = 100
export const ITEM_SUGGESTIONS = ['Physiotherapy session', 'Initial assessment', 'Home visit', 'Video consultation', 'Follow-up session']

export const blankLine = (): InvoiceLine => ({ description: '', sessions: '1', amount: '' })
export const sessionsOf = (line: InvoiceLine) => Math.min(MAX_SESSIONS, Math.max(1, Math.floor(Number(line.sessions) || 1)))
export const lineTotal = (line: InvoiceLine) => sessionsOf(line) * (Number(line.amount) || 0)

/** Lines worth sending (a blank last line is ignored), and whether each is complete. */
export function filledLines(lines: InvoiceLine[]) {
  const filled = lines.filter((line) => line.description.trim() || Number(line.amount) > 0)
  return { filled, complete: filled.length > 0 && filled.every((line) => line.description.trim() && Number(line.amount) > 0) }
}

/** What the patient is charged: the lines, less any package discount (never more than the lines). */
export function lineSums(lines: InvoiceLine[], discount: string, allowDiscount: boolean) {
  const charged = lines.reduce((sum, line) => sum + lineTotal(line), 0)
  const sessions = lines.reduce((sum, line) => sum + (Number(line.amount) > 0 ? sessionsOf(line) : 0), 0)
  const discountValue = allowDiscount ? Math.min(Math.max(0, Number(discount) || 0), charged) : 0
  return { charged, sessions, discountValue, subtotal: charged - discountValue }
}

/** billing.createInvoice items: sessions as the quantity, the price of one, and the line total. */
export function toInvoiceItems(lines: InvoiceLine[]) {
  return lines.map((line) => ({
    description: line.description.trim(),
    quantity: sessionsOf(line),
    unitPrice: Number(line.amount),
    totalPrice: lineTotal(line),
  }))
}

const PRICE_MEMORY_KEY = 'rh-physio-invoice-prices'

function rememberedPrices(): Record<string, string> {
  try {
    return JSON.parse(window.localStorage.getItem(PRICE_MEMORY_KEY) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

/** Call once a request is sent: next time, picking the same line fills in this price. */
export function rememberPrices(lines: InvoiceLine[]) {
  try {
    const prices = rememberedPrices()
    for (const line of lines) if (line.description.trim() && Number(line.amount) > 0) prices[line.description.trim().toLowerCase()] = line.amount
    window.localStorage.setItem(PRICE_MEMORY_KEY, JSON.stringify(prices))
  } catch {
    // Private browsing: nothing is remembered
  }
}

export function InvoiceLinesEditor({
  lines,
  onChange,
  discount,
  onDiscountChange,
  allowDiscount,
  symbol,
  listId,
}: {
  lines: InvoiceLine[]
  onChange: (lines: InvoiceLine[]) => void
  discount: string
  onDiscountChange: (value: string) => void
  /** A clinic sets its own prices, so its clinicians don't give discounts here */
  allowDiscount: boolean
  symbol: string
  listId: string
}) {
  const setLine = (index: number, patch: Partial<InvoiceLine>) => onChange(lines.map((line, i) => (i === index ? { ...line, ...patch } : line)))
  // Picking a line you've charged for before fills in your usual price
  const setDescription = (index: number, description: string) => {
    const line = lines[index]
    const remembered = line.amount ? undefined : rememberedPrices()[description.trim().toLowerCase()]
    setLine(index, { description, ...(remembered ? { amount: remembered } : {}) })
  }
  const step = (index: number, by: number) => setLine(index, { sessions: String(Math.min(MAX_SESSIONS, Math.max(1, sessionsOf(lines[index]) + by))) })
  const { sessions } = lineSums(lines, discount, allowDiscount)
  const prefix = symbol.length > 1 ? 'pl-12' : 'pl-7'

  return (
    <div>
      <div className="space-y-3">
        {lines.map((line, index) => (
          <div key={index} className="space-y-1.5">
            <div className="flex flex-wrap gap-2 sm:flex-nowrap">
              <Input
                className={cn(fieldClass, 'min-w-0 basis-full sm:basis-auto sm:flex-1')}
                value={line.description}
                onChange={(e) => setDescription(index, e.target.value)}
                placeholder="e.g. Physiotherapy session"
                aria-label={`What line ${index + 1} is for`}
                list={listId}
              />
              {/* Sessions: − 10 + */}
              <div className="flex h-11 shrink-0 items-center rounded-xl border border-pt-line-strong" role="group" aria-label={`Sessions, line ${index + 1}`}>
                <button
                  type="button"
                  className="h-full w-8 text-lg text-pt-muted hover:text-pt-ink disabled:opacity-30"
                  onClick={() => step(index, -1)}
                  disabled={sessionsOf(line) <= 1}
                  aria-label="One fewer session"
                >
                  −
                </button>
                <input
                  className="h-full w-9 bg-transparent text-center text-sm tabular-nums text-pt-ink outline-none"
                  inputMode="numeric"
                  value={line.sessions}
                  onChange={(e) => setLine(index, { sessions: e.target.value.replace(/[^\d]/g, '').slice(0, 3) })}
                  onBlur={() => setLine(index, { sessions: String(sessionsOf(line)) })}
                  aria-label="Number of sessions"
                />
                <button
                  type="button"
                  className="h-full w-8 text-lg text-pt-muted hover:text-pt-ink disabled:opacity-30"
                  onClick={() => step(index, 1)}
                  disabled={sessionsOf(line) >= MAX_SESSIONS}
                  aria-label="One more session"
                >
                  +
                </button>
              </div>
              <div className="relative min-w-0 flex-1 sm:w-32 sm:flex-none">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-pt-muted">{symbol}</span>
                <Input
                  className={cn(fieldClass, prefix, 'tabular-nums')}
                  inputMode="numeric"
                  value={line.amount}
                  onChange={(e) => setLine(index, { amount: e.target.value.replace(/[^\d]/g, '') })}
                  placeholder={sessionsOf(line) > 1 ? 'Price of one' : '15000'}
                  aria-label={`Price of one session, line ${index + 1}`}
                />
              </div>
              {lines.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="shrink-0 text-pt-faint hover:text-pt-rose-fg"
                  onClick={() => onChange(lines.filter((_, i) => i !== index))}
                  aria-label={`Remove line ${index + 1}`}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
            {sessionsOf(line) > 1 && Number(line.amount) > 0 && (
              <p className="pl-1 text-xs tabular-nums text-pt-muted">
                {sessionsOf(line)} sessions × {formatNaira(Number(line.amount))} = <span className="font-semibold text-pt-ink">{formatNaira(lineTotal(line))}</span>
              </p>
            )}
          </div>
        ))}
        <datalist id={listId}>
          {ITEM_SUGGESTIONS.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </div>
      <Button type="button" variant="ghost" size="sm" className="mt-1 h-8 rounded-lg px-2 text-pt-ink hover:bg-pt-hover" onClick={() => onChange([...lines, blankLine()])}>
        <Plus className="mr-1 h-4 w-4" />
        Add another line
      </Button>
      {allowDiscount && sessions > 1 && (
        <div className="mt-2 flex items-center gap-2">
          <span className="text-sm text-pt-muted">Package discount (optional)</span>
          <div className="relative w-32">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-pt-muted">{symbol}</span>
            <Input
              className={cn(fieldClass, prefix, 'tabular-nums')}
              inputMode="numeric"
              value={discount}
              onChange={(e) => onDiscountChange(e.target.value.replace(/[^\d]/g, ''))}
              placeholder="0"
              aria-label="Package discount"
            />
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * The sessions on a request, counted as a package (22 Dec 2026): what billing.createInvoice takes
 * as countAsPackage. Named after the first line with several sessions, e.g. "Physiotherapy session".
 */
export function packageFromLines(lines: InvoiceLine[], sessions: number) {
  const line = lines.find((l) => l.description.trim() && Number(l.amount) > 0 && sessionsOf(l) > 1)
  return { sessions, name: (line?.description.trim() || `${sessions} sessions`).slice(0, 80) }
}

/** "Track these 10 sessions": each attended visit uses one, and the calendar shows 1/10, 2/10… by their name. */
export function CountAsPackage({ sessions, checked, onChange }: { sessions: number; checked: boolean; onChange: (checked: boolean) => void }) {
  if (sessions < 2) return null
  const preview = {
    appointmentId: 'preview',
    source: 'package' as const,
    state: 'planned' as const,
    n: 1,
    total: sessions,
    leftAfter: sessions - 1,
    name: '',
    packageNumber: 1,
    packageCount: 1,
    soldAt: 0,
    expiresAt: null,
    unpaid: false,
    overBooked: 0,
  }
  return (
    <label
      className={cn(
        'flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition-colors',
        checked ? 'border-pt-green-fg/30 bg-pt-green-bg/50' : 'border-pt-line hover:bg-pt-hover'
      )}
    >
      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#16181c]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-pt-ink">
          Track these {sessions} sessions
          <SessionTagPill tag={preview} />
          <NewTag since={SESSION_TAGS_SINCE} />
        </span>
        <span className="mt-0.5 block text-xs leading-relaxed text-pt-muted">
          Each visit you mark attended uses one. Your calendar shows 1/{sessions}, 2/{sessions}… by their name, and flags the last paid
          session so you know when to bill again.
        </span>
      </span>
    </label>
  )
}

/** The "You charge" rows of the summary: sessions and any package discount. */
export function ChargeRows({ charged, sessions, discountValue }: { charged: number; sessions: number; discountValue: number }) {
  return (
    <>
      <div className="flex justify-between text-pt-muted">
        <span>You charge{sessions > 1 ? ` for ${sessions} sessions` : ''}</span>
        <span className="tabular-nums text-pt-ink">{formatNaira(charged)}</span>
      </div>
      {discountValue > 0 && (
        <div className="mt-1.5 flex justify-between text-pt-muted">
          <span>Package discount</span>
          <span className="tabular-nums">−{formatNaira(discountValue)}</span>
        </div>
      )}
    </>
  )
}
