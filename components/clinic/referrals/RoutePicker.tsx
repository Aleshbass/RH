'use client'

/**
 * "Referral route" on the add-patient forms and the patient record: search the practice's saved
 * pharmacies, doctors and health centres, pick a general one ("Walk-in"), or add a new one by name
 * without leaving the form. The list opens in the form itself, so it scrolls well on a phone.
 */

import { useId, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Loader2, Plus, Search, X } from '@/components/icons'
import { friendlyError } from '@/components/clinic/patients/patient-record-shared'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'
import { GENERAL_ROUTES, PROFILE_TYPES, routesApi, typeLabel, type PickedRoute, type ProfileType } from './routesApi'

export const UNPICKED_ROUTE = 'Choose the referral route from the list, press Add, or clear it.'

const optionClass = 'flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm text-pt-ink transition hover:bg-pt-hover focus-visible:bg-pt-hover focus-visible:outline-none'
const chipClass = 'min-h-9 rounded-full border border-pt-line-strong bg-pt-surface px-3 text-sm text-pt-ink transition hover:bg-pt-hover'

export function RoutePicker({
  value,
  onChange,
  onTyping,
}: {
  value: PickedRoute | null
  onChange: (route: PickedRoute | null) => void
  /** What's typed but not chosen yet, so the form can stop before losing it (UNPICKED_ROUTE) */
  onTyping?: (text: string) => void
}) {
  const id = useId()
  const routes = useQuery(routesApi.list, {})
  const quickAdd = useMutation(routesApi.quickAdd)
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)

  const choose = (route: PickedRoute) => {
    onChange(route)
    onTyping?.('')
    setSearch('')
    setOpen(false)
    setAdding(false)
  }

  if (value) {
    return (
      <div className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-pt-line bg-pt-sunken py-1 pl-3 pr-1">
        <p className="min-w-0 truncate text-sm text-pt-ink">
          <span className="font-medium">{value.name}</span>
          {'routeId' in value.choice && <span className="text-pt-muted"> · {typeLabel(value.type)}</span>}
        </p>
        <button
          type="button"
          onClick={() => onChange(null)}
          aria-label={`Remove ${value.name}`}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-pt-muted transition hover:bg-pt-hover hover:text-pt-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    )
  }

  const term = search.trim().toLowerCase()
  const found = (routes ?? []).filter((r) => !term || `${r.name} ${r.area ?? ''} ${typeLabel(r.type)}`.toLowerCase().includes(term))
  const exact = (routes ?? []).some((r) => r.name.toLowerCase() === term)
  const general = GENERAL_ROUTES.filter((g) => !term || g.label.toLowerCase().includes(term))

  const add = async (type: ProfileType) => {
    setBusy(true)
    try {
      const made = await quickAdd({ name: search.trim(), type })
      playSound('success')
      choose({ choice: { routeId: made.routeId }, name: made.name, type: made.type })
    } catch (err) {
      playSound('error')
      toast.error(friendlyError(err, 'Could not add the referral route. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-pt-faint" aria-hidden />
        <Input
          value={search}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setSearch(e.target.value)
            onTyping?.(e.target.value.trim())
            setOpen(true)
            setAdding(false)
          }}
          // Enter picks the only match, and never sends the whole form
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            if (term && found.length === 1) choose({ choice: { routeId: found[0]._id }, name: found[0].name, type: found[0].type })
          }}
          placeholder="Search or add, e.g. John Doe Pharmacy"
          aria-label="Search referral routes"
          aria-expanded={open}
          aria-controls={id}
          maxLength={100}
          autoComplete="off"
          className="h-11 border-pt-line bg-pt-surface pl-9 text-sm"
        />
      </div>
      {open && (
        <div id={id} className="mt-1.5 overflow-hidden rounded-xl border border-pt-line bg-pt-surface">
          {found.length > 0 && (
            <ul className="max-h-48 divide-y divide-pt-line overflow-y-auto">
              {found.map((r) => (
                <li key={r._id}>
                  <button type="button" className={optionClass} onClick={() => choose({ choice: { routeId: r._id }, name: r.name, type: r.type })}>
                    <span className="min-w-0 truncate font-medium">{r.name}</span>
                    <span className="shrink-0 text-xs text-pt-muted">{r.area ?? typeLabel(r.type)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {term && !exact && !adding && (
            <button type="button" className={cn(optionClass, 'justify-start font-medium', found.length > 0 && 'border-t border-pt-line')} onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4 shrink-0" />
              <span className="min-w-0 truncate">Add “{search.trim()}”</span>
            </button>
          )}
          {adding && (
            <div className={cn('p-3', found.length > 0 && 'border-t border-pt-line')}>
              <p className="mb-2 flex items-center gap-2 text-xs font-medium text-pt-ink">
                What is {search.trim()}?{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {PROFILE_TYPES.map((t) => (
                  <button key={t.value} type="button" disabled={busy} className={cn(chipClass, 'disabled:opacity-60')} onClick={() => void add(t.value)}>
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {!adding && general.length > 0 && (
            <div className={cn('p-3', (found.length > 0 || term) && 'border-t border-pt-line')}>
              <p className="mb-2 text-xs text-pt-muted">Or choose one of these</p>
              <div className="flex flex-wrap gap-1.5">
                {general.map((g) => (
                  <button key={g.value} type="button" className={chipClass} onClick={() => choose({ choice: { general: g.value }, name: g.label, type: g.value })}>
                    {g.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="flex justify-end border-t border-pt-line p-1">
            <Button type="button" variant="ghost" size="sm" className="h-9 text-sm text-pt-muted" onClick={() => setOpen(false)}>
              Close list
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
