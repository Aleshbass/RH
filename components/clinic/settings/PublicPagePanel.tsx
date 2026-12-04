'use client'

import { useEffect, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { toast } from 'sonner'
import { Copy, ExternalLink, Loader2, WhatsApp } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Panel, StatusBadge, primaryButtonClass } from '@/components/clinic/ui'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { errorText } from '@/components/clinic/hmo/hmoApi'
import { publicAppUrl } from '@/lib/public-app-url'
import { playSound } from '@/lib/sounds'

type PageSettings = {
  slug: string
  enabled: boolean
  headline: string | null
  showPrices: boolean
  showTeam: boolean
  bookingOn: boolean
  minNoticeHours: number
  reviewLink: string | null
}

const getRef = makeFunctionReference<
  'query',
  Record<string, never>,
  { kind?: 'clinic' | 'solo'; suggestedSlug: string; hasHours: boolean; hasServices: boolean; page: PageSettings | null } | null
>('clinicPublic:getMyPublicPage')
const saveRef = makeFunctionReference<
  'mutation',
  {
    slug: string
    enabled: boolean
    headline?: string
    showPrices: boolean
    showTeam: boolean
    bookingOn: boolean
    minNoticeHours?: number
    reviewLink?: string
  },
  { slug: string }
>('clinicPublic:saveMyPublicPage')

/**
 * Clinic settings › Public page: the clinic's own page at /c/<link>, listed at /clinics, where
 * anyone can see the clinic and ask to book. Requests arrive in Appointments.
 */
export function PublicPagePanel() {
  const { requireFullAccess } = useClinicAccess()
  const data = useQuery(getRef, {})
  const save = useMutation(saveRef)
  const [form, setForm] = useState<PageSettings | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!data || form) return
    setForm(
      data.page ?? {
        slug: data.suggestedSlug,
        enabled: false,
        headline: '',
        showPrices: true,
        showTeam: true,
        bookingOn: true,
        minNoticeHours: 2,
        reviewLink: null,
      }
    )
  }, [data, form])

  if (!data || !form) return null
  // A clinic's page is at /c/, an independent physio's at /p/
  const solo = data.kind === 'solo'
  const prefix = solo ? '/p/' : '/c/'
  const link = `${publicAppUrl()}${prefix}${data.page?.slug ?? form.slug}`
  const live = Boolean(data.page?.enabled)

  const submit = async () => {
    if (!requireFullAccess('Public page')) return
    setBusy(true)
    try {
      const { slug } = await save({
        slug: form.slug,
        enabled: form.enabled,
        headline: form.headline || undefined,
        showPrices: form.showPrices,
        showTeam: form.showTeam,
        bookingOn: form.bookingOn,
        minNoticeHours: form.minNoticeHours,
        reviewLink: form.reviewLink || undefined,
      })
      setForm({ ...form, slug })
      playSound('success')
      toast.success(form.enabled ? 'Your page is live' : 'Saved. Your page is off.')
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not save your page.'))
    } finally {
      setBusy(false)
    }
  }

  const toggle = (key: 'enabled' | 'showPrices' | 'showTeam' | 'bookingOn', label: string, hint: string) => (
    <label className="flex items-start justify-between gap-4 py-3">
      <span>
        <span className="block text-sm font-medium text-pt-ink">{label}</span>
        <span className="block text-xs text-pt-muted">{hint}</span>
      </span>
      <Switch checked={form[key]} onCheckedChange={(checked) => setForm({ ...form, [key]: checked })} />
    </label>
  )

  return (
    <Panel
      title={solo ? 'Booking page' : 'Public page'}
      description={
        solo
          ? 'Your own page, where anyone can see your services and ask to book a free time. No account needed.'
          : "Your clinic's own page, where anyone can see your services and ask to book. No account needed."
      }
      actions={live ? <StatusBadge tone="green">Live</StatusBadge> : <StatusBadge>Off</StatusBadge>}
    >
      <div id="public-page" className="scroll-mt-20 space-y-4 p-4 sm:p-5">
        {live && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-pt-sunken px-3 py-2">
            <p className="min-w-0 flex-1 truncate text-sm text-pt-ink">{link}</p>
            <Button
              size="sm"
              variant="ghost"
              className="h-8"
              onClick={async () => {
                await navigator.clipboard.writeText(link)
                toast.success('Link copied')
              }}
            >
              <Copy className="mr-1 h-3.5 w-3.5" />
              Copy
            </Button>
            <Button asChild size="sm" variant="ghost" className="h-8">
              <a href={`https://wa.me/?text=${encodeURIComponent(`Book a visit with us: ${link}`)}`} target="_blank" rel="noreferrer">
                <WhatsApp className="mr-1 h-3.5 w-3.5" />
                Share
              </a>
            </Button>
            <Button asChild size="sm" variant="ghost" className="h-8">
              <a href={link} target="_blank" rel="noreferrer">
                <ExternalLink className="mr-1 h-3.5 w-3.5" />
                Open
              </a>
            </Button>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5">
            <span className="text-xs font-medium text-pt-ink">Your link</span>
            <div className="flex items-center gap-1 rounded-md border border-pt-line bg-pt-surface pl-3">
              <span className="shrink-0 text-sm text-pt-muted">{prefix}</span>
              <Input
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })}
                className="h-10 border-0 pl-0 text-sm shadow-none focus-visible:ring-0"
              />
            </div>
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-medium text-pt-ink">One line about you (optional)</span>
            <Input
              value={form.headline ?? ''}
              onChange={(e) => setForm({ ...form, headline: e.target.value })}
              placeholder="e.g. Sports and spine physiotherapy in Lekki"
              className="h-10 text-sm"
            />
          </label>
        </div>
        <div className="divide-y divide-pt-line">
          {toggle('enabled', 'Page is on', solo ? 'Shown at your link.' : 'Shown at your link and in the Rehabify clinic list.')}
          {toggle('bookingOn', 'Take booking requests', 'Visitors pick a free time; you confirm it by phone or WhatsApp.')}
          {toggle('showPrices', 'Show prices', solo ? 'Your session rates (Settings › Profile).' : 'From Services and prices above.')}
          {!solo && toggle('showTeam', 'Show your clinicians', 'Names, photos and specialities.')}
        </div>
        {form.bookingOn && (
          <label className="flex items-center gap-3 text-sm text-pt-ink">
            Earliest time a visitor can pick:
            <select
              value={form.minNoticeHours}
              onChange={(e) => setForm({ ...form, minNoticeHours: Number(e.target.value) })}
              className="h-9 rounded-md border border-pt-line bg-pt-surface px-2 text-sm"
            >
              {[0, 1, 2, 4, 12, 24, 48].map((h) => (
                <option key={h} value={h}>
                  {h === 0 ? 'Any time from now' : `${h} hour${h === 1 ? '' : 's'} from now`}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-pt-ink">Google review link (optional)</span>
          <Input
            value={form.reviewLink ?? ''}
            onChange={(e) => setForm({ ...form, reviewLink: e.target.value })}
            placeholder="https://g.page/r/…/review"
            className="h-10 text-sm"
          />
          <span className="block text-xs text-pt-muted">
            From your Google Business Profile (Ask for reviews). Offered to patients who rate you 9 or 10, and in Recall &amp; reviews.
          </span>
        </label>
        {(!data.hasHours || !data.hasServices) && (
          <p className="rounded-xl bg-pt-sunken px-3 py-2 text-xs text-pt-muted">
            {!data.hasHours ? (solo ? 'Set your working hours (Settings › Working hours) so visitors can pick a time. ' : 'Add your opening hours above so visitors can pick a time. ') : ''}
            {!data.hasServices ? (solo ? 'Add your session rates (Settings › Profile) so visitors know what you offer.' : 'Add your services and prices so visitors know what you offer.') : ''}
          </p>
        )}
        <div className="flex justify-end">
          <Button className={primaryButtonClass} onClick={submit} disabled={busy}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Save page
          </Button>
        </div>
      </div>
    </Panel>
  )
}
