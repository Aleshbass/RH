'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { CalendarClock, Loader2, Search, Upload, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { NewTag } from '@/components/common/NewTag'
import { cardClass, ConfirmDialog, inputClass, primaryButtonClass, softButtonClass } from '@/components/admin/ui'
import {
  AUDIENCE_LABEL,
  HEADING_SIZE,
  MERGE_TAGS,
  TEXT_SIZE,
  cleanSize,
  greetAs,
  fillMergeTags,
  renderMarketingEmail,
  sizeAdvice,
  usesClinicName,
  type GreetBy,
  type MarketingAudience,
  type MarketingContent,
  type TitleMode,
} from '@/lib/email/marketing'
import { bodyHasText } from '@/lib/email/richText'
import { EmailBodyEditor } from './EmailBodyEditor'
import { EMAIL_IMAGE_ACCEPT, uploadErrorText, useEmailImageUpload } from './useEmailImageUpload'
import { ScheduleDialog, errorText } from './ScheduleDialog'
import { sendTimeText, type SendPlan } from '@/lib/email/schedule'
import { marketingApi, type ChosenPerson, type MarketingDraft, type MarketingOverview } from '@/lib/marketingApi'
import type { Id } from '@/convex/_generated/dataModel'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'

const AUDIENCES: MarketingAudience[] = ['everyone', 'patients', 'physiotherapists', 'clinics', 'partners', 'contacts', 'individual']
const EMPTY: MarketingContent = { subject: '', previewText: '', heading: '', body: '', ctaLabel: '', ctaUrl: '', imageUrl: '', imageLinkUrl: '' }
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const labelClass = 'text-sm font-medium text-rh-ink dark:text-white'
const hintClass = 'text-xs text-neutral-500 dark:text-neutral-400'

/** The preview fills the name tags with these; each real email gets its own */
const SAMPLE = { firstName: 'Ada', clinicName: 'Your Clinic Name' }
const GREETINGS: { id: GreetBy; label: string; clinicOnly?: boolean }[] = [
  { id: 'first_name', label: 'Hello + first name' },
  { id: 'clinic_name', label: 'Hello + clinic name', clinicOnly: true },
  { id: 'none', label: 'No greeting' },
]
const tagButtonClass = 'rounded bg-rh-canvas px-1 font-mono text-rh-ink dark:bg-white/10 dark:text-white'

function useDebounced<T>(value: T, ms = 250) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), ms)
    return () => window.clearTimeout(t)
  }, [value, ms])
  return debounced
}

/** When titles, sign-offs, drafts and scheduling went live (the "New" tags) */
export const CAMPAIGN_TOOLS_SINCE = '2026-12-31T13:00:00Z'
const AUTOSAVE_MS = 1500

const TITLE_CHOICES: { id: TitleMode | 'none'; label: string }[] = [
  { id: 'none', label: 'No title' },
  { id: 'auto', label: 'Their own (PT, Dr)' },
  { id: 'custom', label: 'Same for everyone' },
]
const SIGN_OFF_CHOICES = [
  { id: 'team', label: 'The Rehabify Team' },
  { id: 'custom', label: 'A person' },
  { id: 'none', label: 'No sign-off' },
] as const

function Choices<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { id: T; label: string }[]; onChange: (id: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            'rounded-full border px-3 py-1.5 text-xs font-medium',
            value === o.id
              ? 'border-rh-ink bg-rh-ink text-white dark:border-white dark:bg-white dark:text-rh-ink'
              : 'border-black/10 text-rh-ink dark:border-white/15 dark:text-white'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

const ADVICE_TONE = {
  good: 'text-emerald-700 dark:text-emerald-300',
  careful: 'text-amber-700 dark:text-amber-300',
  bad: 'text-red-700 dark:text-red-300',
} as const

/** A size slider that says when it's too small or too big (owner, 25 Dec 2026). */
function SizeSlider({ id, label, value, rule, onChange }: { id: string; label: string; value: number | undefined; rule: typeof TEXT_SIZE; onChange: (px: number | undefined) => void }) {
  const px = value ?? rule.usual
  const advice = sizeAdvice(px, rule)
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id} className={labelClass}>{label}</Label>
        <span className="flex items-center gap-2 text-xs tabular-nums text-neutral-600 dark:text-neutral-300">
          {px !== rule.usual && (
            <button type="button" onClick={() => onChange(undefined)} className="font-medium text-rh-ink underline underline-offset-2 dark:text-white">
              Reset
            </button>
          )}
          {px} px
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={rule.min}
        max={rule.max}
        step={1}
        value={px}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-describedby={`${id}-advice`}
        className="h-6 w-full cursor-pointer accent-[#00cd0f]"
      />
      <p id={`${id}-advice`} aria-live="polite" className={cn('text-xs font-medium', ADVICE_TONE[advice.level])}>
        {advice.text}
      </p>
    </div>
  )
}

type ComposerProps = {
  overview: MarketingOverview | undefined
  /** After "Send" or "Schedule": the email has left the composer */
  onDone: (where: 'sent' | 'drafts') => void
  /** The draft this email is saved in, once it has one */
  onDraftId: (id: Id<'marketingDrafts'>) => void
}

/** Opens `draftId` when given. Its first answer is kept, so later saves don't reset what's being typed. */
export function Composer({ draftId, ...props }: ComposerProps & { draftId?: Id<'marketingDrafts'> }) {
  const [draft, setDraft] = useState<MarketingDraft | null | undefined>(draftId ? undefined : null)
  const found = useQuery(marketingApi.draft, draftId && draft === undefined ? { draftId } : 'skip')
  if (draft === undefined && found !== undefined) setDraft(found)
  if (draft === undefined) return <div className="h-96 animate-pulse rounded-2xl bg-black/[0.04] dark:bg-white/[0.04]" />
  if (draftId && draft === null) {
    return <p className={cn(cardClass, 'p-5 text-sm text-neutral-600 dark:text-neutral-300')}>This draft was sent or deleted.</p>
  }
  return <ComposerForm draft={draft} {...props} />
}

function contentFrom(draft: MarketingDraft): MarketingContent {
  return {
    ...EMPTY,
    ...Object.fromEntries(
      (['subject', 'previewText', 'heading', 'body', 'ctaLabel', 'ctaUrl', 'imageUrl', 'imageLinkUrl', 'greetBy', 'textSize', 'headingSize', 'titleMode', 'titleText', 'signOffMode', 'signOffClosing', 'signOffName', 'signOffRole'] as const)
        .filter((key) => draft[key] !== undefined)
        .map((key) => [key, draft[key]])
    ),
  }
}

function ComposerForm({ draft, overview, onDone, onDraftId }: ComposerProps & { draft: MarketingDraft | null }) {
  const createCampaign = useMutation(marketingApi.createCampaign)
  const sendTest = useMutation(marketingApi.sendTest)

  const [audience, setAudience] = useState<MarketingAudience>(draft?.audience ?? 'everyone')
  const [content, setContent] = useState<MarketingContent>(() => (draft ? contentFrom(draft) : EMPTY))
  const [picked, setPicked] = useState<ChosenPerson[]>(draft?.people ?? [])
  const [pasted, setPasted] = useState('')
  const [search, setSearch] = useState('')
  const [device, setDevice] = useState<'desktop' | 'phone'>('desktop')
  const [confirming, setConfirming] = useState(false)
  const [scheduling, setScheduling] = useState(false)
  const [testing, setTesting] = useState(false)
  const uploadImage = useEmailImageUpload()
  const imageInput = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const pickTopImage = async (file: File | undefined) => {
    if (!file) return
    setUploading(true)
    try {
      const url = await uploadImage(file)
      setContent((c) => ({ ...c, imageUrl: url }))
      toast.success('Picture added at the top of the email.')
    } catch (error) {
      toast.error(uploadErrorText(error))
    } finally {
      setUploading(false)
      if (imageInput.current) imageInput.current.value = ''
    }
  }

  const q = useDebounced(search.trim())
  const matches = useQuery(marketingApi.findPeople, audience === 'individual' && q.length >= 2 ? { q } : 'skip')

  const set = (key: Exclude<keyof MarketingContent, 'greetBy' | 'textSize' | 'headingSize' | 'titleMode' | 'signOffMode'>) => (value: string) => setContent((c) => ({ ...c, [key]: value }))
  // The clinic name is known only for clinics (and for chosen people who own one)
  const clinicNameAllowed = audience === 'clinics' || audience === 'individual'
  const greetBy: GreetBy = content.greetBy === 'clinic_name' && !clinicNameAllowed ? 'first_name' : content.greetBy ?? 'first_name'
  const namesClinic = clinicNameAllowed && usesClinicName({ ...content, greetBy })
  const copyTag = (tag: string) => {
    const done = () => toast.success(`Copied ${tag}. Paste it where the name should go.`)
    const fallback = () => toast.message(`Type ${tag} where the name should go.`)
    if (navigator.clipboard) navigator.clipboard.writeText(tag).then(done, fallback)
    else fallback()
  }

  // One-to-one recipients: picked people plus anything pasted
  const people = useMemo(() => {
    const fromPaste = pasted.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL_RE.test(e))
    const known = new Set(picked.map((p) => p.email))
    return [...picked, ...Array.from(new Set(fromPaste)).filter((email) => !known.has(email)).map((email): ChosenPerson => ({ email }))]
  }, [picked, pasted])
  // Leaving the box turns the addresses in it into people above; anything else stays to be fixed
  const keepPasted = () => {
    if (people.length === picked.length) return
    setPicked(people)
    setPasted((text) => text.split(/[\s,;]+/).filter((e) => e && !EMAIL_RE.test(e)).join(', '))
  }

  const count = audience === 'individual' ? people.length : overview?.counts[audience] ?? 0
  const hasMessage = bodyHasText(content.body)
  const ready = Boolean(content.subject.trim() && content.heading.trim() && hasMessage) && count > 0

  const titleMode: TitleMode | 'none' = greetBy === 'first_name' ? content.titleMode ?? 'none' : 'none'
  // The preview greets one sample person: the first chosen person's title, or what the group mostly gets
  const sample = useMemo(() => {
    const autoTitle = audience === 'physiotherapists' ? 'PT' : audience === 'partners' ? 'Dr' : undefined
    const { name, title } = greetAs(content, { name: SAMPLE.firstName, autoTitle, title: audience === 'individual' ? picked[0]?.title : undefined })
    return { firstName: name, title, clinicName: SAMPLE.clinicName }
  }, [content, audience, picked])

  const preview = useMemo(
    () =>
      renderMarketingEmail(
        {
          ...content,
          heading: content.heading || 'Your heading',
          body: hasMessage ? content.body : 'Your message appears here.',
          greetBy,
        },
        // Previewed with sample names; each person gets their own ("Hello there," when it isn't known)
        { greetingName: SAMPLE.firstName, unsubscribeUrl: '#', merge: sample }
      ),
    [content, hasMessage, greetBy, sample]
  )

  const payload = () => ({
    subject: content.subject,
    heading: content.heading,
    body: content.body,
    previewText: content.previewText || undefined,
    ctaLabel: content.ctaLabel || undefined,
    ctaUrl: content.ctaUrl || undefined,
    imageUrl: content.imageUrl || undefined,
    imageLinkUrl: (content.imageUrl && content.imageLinkUrl) || undefined,
    ...(greetBy !== 'first_name' ? { greetBy } : {}),
    textSize: cleanSize(content.textSize, TEXT_SIZE),
    headingSize: cleanSize(content.headingSize, HEADING_SIZE),
    ...(titleMode !== 'none' ? { titleMode, titleText: content.titleText || undefined } : {}),
    ...(content.signOffMode
      ? {
          signOffMode: content.signOffMode,
          signOffClosing: content.signOffClosing || undefined,
          signOffName: content.signOffName || undefined,
          signOffRole: content.signOffRole || undefined,
        }
      : {}),
  })

  // ── Saving as a draft, by itself, once something is written ──
  const saveDraft = useMutation(marketingApi.saveDraft)
  const scheduleDraft = useMutation(marketingApi.scheduleDraft)
  const draftIdRef = useRef(draft?._id)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>(draft ? 'saved' : 'idle')
  const [saveError, setSaveError] = useState('')
  const toSave = { ...payload(), audience, ...(audience === 'individual' ? { people } : {}) }
  const written = Boolean(
    draftIdRef.current || content.subject.trim() || content.heading.trim() || content.previewText?.trim() || hasMessage || content.imageUrl?.trim() || content.ctaLabel?.trim()
  )
  const key = JSON.stringify(toSave)
  const latest = useRef({ toSave, key, written })
  latest.current = { toSave, key, written }
  const savedKey = useRef(key)
  const inFlight = useRef<Promise<unknown> | null>(null)
  // Sent or scheduled: nothing more may be saved from here
  const closed = useRef(false)
  const onDraftIdRef = useRef(onDraftId)
  onDraftIdRef.current = onDraftId

  /** Saves what's on screen now, one save at a time so a new email never makes two drafts. */
  const saveNow = useCallback(async () => {
    while (inFlight.current) await inFlight.current.catch(() => undefined)
    const now = latest.current
    if (closed.current || !now.written || (draftIdRef.current && now.key === savedKey.current)) return draftIdRef.current
    setSaveState('saving')
    const run = saveDraft({ ...now.toSave, ...(draftIdRef.current ? { draftId: draftIdRef.current } : {}) })
    inFlight.current = run
    try {
      const { draftId } = await run
      savedKey.current = now.key
      if (!draftIdRef.current) {
        draftIdRef.current = draftId
        onDraftIdRef.current(draftId)
      }
      setSaveState('saved')
      return draftId
    } catch (error) {
      setSaveError(errorText(error, 'Check your internet connection.'))
      setSaveState('error')
      throw error
    } finally {
      inFlight.current = null
    }
  }, [saveDraft])

  useEffect(() => {
    if (!written || key === savedKey.current) return
    const timer = window.setTimeout(() => void saveNow().catch(() => undefined), AUTOSAVE_MS)
    return () => window.clearTimeout(timer)
  }, [key, written, saveNow])
  // Leaving the page within that second and a half still saves
  useEffect(() => () => {
    if (latest.current.key !== savedKey.current) void saveNow().catch(() => undefined)
  }, [saveNow])

  const schedule = async (plan: SendPlan) => {
    const draftId = await saveNow()
    if (!draftId) throw new Error('Write the email first.')
    closed.current = true
    try {
      const { sendAt } = await scheduleDraft({ draftId, ...plan })
      playSound('success')
      toast.success(`Scheduled for ${sendTimeText(sendAt, plan.timeZone)}.`)
      onDone('drafts')
    } catch (error) {
      closed.current = false
      throw error
    }
  }

  const test = async () => {
    setTesting(true)
    try {
      const { to } = await sendTest(payload())
      toast.success(`Test sent to ${to}`)
    } catch (error) {
      playSound('error')
      toast.error(errorText(error, 'Could not send the test'))
    } finally {
      setTesting(false)
    }
  }

  const send = async () => {
    closed.current = true
    try {
      while (inFlight.current) await inFlight.current.catch(() => undefined)
      const { recipientCount, leftOut } = await createCampaign({
        ...toSave,
        ...(draftIdRef.current ? { draftId: draftIdRef.current } : {}),
      })
      playSound('send')
      const skipped = leftOut ? ` ${leftOut} left out: they unsubscribed or their address bounced.` : ''
      toast.success(`Sending to ${recipientCount} ${recipientCount === 1 ? 'person' : 'people'}. Follow it under Sent.${skipped}`)
      onDone('sent')
    } catch (error) {
      closed.current = false
      playSound('error')
      toast.error(errorText(error, 'Could not send the email'))
    } finally {
      setConfirming(false)
    }
  }

  const overToday = overview ? Math.max(0, count - (overview.directDailyLimit - overview.directSentToday)) : 0

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
      <div className="space-y-5">
        {/* Audience */}
        <section className={cn(cardClass, 'p-5')}>
          <h2 className="text-base font-semibold text-rh-ink dark:text-white">Who should get it?</h2>
          <div role="radiogroup" aria-label="Audience" className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {AUDIENCES.map((a) => {
              const selected = audience === a
              const n = a === 'individual' ? null : overview?.counts[a]
              return (
                <button
                  key={a}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setAudience(a)}
                  className={cn(
                    'rounded-xl px-3.5 py-3 text-left ring-1 ring-inset transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-lime',
                    selected
                      ? 'bg-rh-ink text-white ring-rh-ink dark:bg-white dark:text-rh-ink'
                      : 'bg-white text-rh-ink ring-black/[0.08] hover:ring-black/20 dark:bg-white/[0.03] dark:text-white dark:ring-white/10',
                    a === 'individual' && 'col-span-2 sm:col-span-1'
                  )}
                >
                  <span className="block text-sm font-semibold">{AUDIENCE_LABEL[a]}</span>
                  <span className={cn('mt-0.5 block text-xs', selected ? 'text-white/70 dark:text-rh-ink/60' : 'text-neutral-500')}>
                    {n === null ? 'Pick people or paste emails' : n === undefined ? '…' : `${n} ${n === 1 ? 'person' : 'people'}`}
                  </span>
                </button>
              )
            })}
          </div>

          {audience === 'individual' && (
            <div className="mt-5 space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search patients, physios, clinics by name or email"
                  className={cn(inputClass, 'pl-9')}
                  aria-label="Search people"
                />
                {q.length >= 2 && matches && matches.length > 0 && (
                  <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-black/[0.06] bg-white p-1 shadow-lift dark:border-white/10 dark:bg-rh-ink-2">
                    {matches.map((p) => (
                      <li key={p.email}>
                        <button
                          type="button"
                          onClick={() => {
                            setPicked((list) => (list.some((x) => x.email === p.email) ? list : [...list, { email: p.email, name: p.name }]))
                            setSearch('')
                          }}
                          className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-rh-canvas dark:hover:bg-white/[0.05]"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium text-rh-ink dark:text-white">{p.name}</span>
                            <span className="block truncate text-xs text-neutral-500">{p.email}</span>
                          </span>
                          <span className="shrink-0 text-xs capitalize text-neutral-400">{p.role.replace('_', ' ')}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {picked.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {picked.map((p) => (
                    <li key={p.email} className="inline-flex items-center gap-1.5 rounded-full bg-rh-canvas py-1 pl-3 pr-1 text-sm text-rh-ink dark:bg-white/[0.06] dark:text-white">
                      {greetBy === 'first_name' && (
                        <input
                          value={p.title ?? ''}
                          maxLength={20}
                          placeholder="Title"
                          aria-label={`Title for ${p.name || p.email}`}
                          onChange={(e) => setPicked((list) => list.map((x) => (x.email === p.email ? { ...x, title: e.target.value || undefined } : x)))}
                          className="h-6 w-12 rounded-md bg-white px-1.5 text-xs outline-none focus-visible:ring-1 focus-visible:ring-rh-lime dark:bg-white/10"
                        />
                      )}
                      {p.name || p.email}
                      <button
                        type="button"
                        aria-label={`Remove ${p.email}`}
                        onClick={() => setPicked((list) => list.filter((x) => x.email !== p.email))}
                        className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-white dark:hover:bg-white/10"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {picked.length > 0 && greetBy === 'first_name' && <p className={hintClass}>Type a title beside a name (Dr, PT, Prof) to use it for that person only.</p>}

              <div className="space-y-1.5">
                <Label htmlFor="mk-paste" className={labelClass}>Or paste email addresses</Label>
                <Textarea id="mk-paste" rows={2} value={pasted} onChange={(e) => setPasted(e.target.value)} onBlur={keepPasted} placeholder="ada@example.com, tunde@example.com" className={inputClass} />
                <p className={hintClass}>Up to 50 people this way. For more, add them under Contacts and send to Added contacts.</p>
              </div>
            </div>
          )}
        </section>

        {/* Message */}
        <section className={cn(cardClass, 'space-y-4 p-5')}>
          <h2 className="text-base font-semibold text-rh-ink dark:text-white">Message</h2>
          <div className="space-y-1.5">
            <Label htmlFor="mk-subject" className={labelClass}>Subject</Label>
            <Input id="mk-subject" maxLength={150} value={content.subject} onChange={(e) => set('subject')(e.target.value)} className={inputClass} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mk-preview" className={labelClass}>Preview text <span className="font-normal text-neutral-400">(optional)</span></Label>
            <Input id="mk-preview" maxLength={200} value={content.previewText} onChange={(e) => set('previewText')(e.target.value)} placeholder="The grey line inboxes show after the subject" className={inputClass} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mk-heading" className={labelClass}>Heading</Label>
            <Input id="mk-heading" maxLength={150} value={content.heading} onChange={(e) => set('heading')(e.target.value)} className={inputClass} />
          </div>
          <div className="space-y-1.5">
            <p className={labelClass}>Greeting</p>
            <div role="radiogroup" aria-label="Greeting" className="flex flex-wrap gap-2">
              {GREETINGS.filter((g) => !g.clinicOnly || clinicNameAllowed).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  role="radio"
                  aria-checked={greetBy === g.id}
                  onClick={() => setContent((c) => ({ ...c, greetBy: g.id }))}
                  className={cn(
                    'rounded-full border px-3 py-1.5 text-xs font-medium',
                    greetBy === g.id
                      ? 'border-rh-ink bg-rh-ink text-white dark:border-white dark:bg-white dark:text-rh-ink'
                      : 'border-black/10 text-rh-ink dark:border-white/15 dark:text-white'
                  )}
                >
                  {g.label}
                </button>
              ))}
            </div>
            {greetBy === 'first_name' && (
              <div className="space-y-2 rounded-xl bg-rh-canvas p-3 dark:bg-white/[0.04]">
                <p className="flex items-center gap-2 text-xs font-medium text-rh-ink dark:text-white">
                  Title before the name <NewTag since={CAMPAIGN_TOOLS_SINCE} />
                </p>
                <Choices label="Title before the name" value={titleMode} options={TITLE_CHOICES} onChange={(id) => setContent((c) => ({ ...c, titleMode: id === 'none' ? undefined : id }))} />
                {titleMode === 'custom' && (
                  <Input
                    value={content.titleText ?? ''}
                    maxLength={20}
                    onChange={(e) => set('titleText')(e.target.value)}
                    placeholder="e.g. Dr"
                    aria-label="Title for everyone"
                    className={cn(inputClass, 'w-32')}
                  />
                )}
                {titleMode === 'auto' && (
                  <p className={hintClass}>Physiotherapists get PT and doctors get Dr. A title already in someone&apos;s name is used instead. Everyone else gets just their first name.</p>
                )}
              </div>
            )}
            {!clinicNameAllowed && <p className={hintClass}>To greet by clinic name, send to Clinics or to people you choose.</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mk-body" className={labelClass}>Message</Label>
            <EmailBodyEditor id="mk-body" value={content.body} onChange={set('body')} />
            <p className={hintClass}>
              Bold, links, headings, lists and quotes show in every email app. To put a name anywhere, type{' '}
              <button type="button" onClick={() => copyTag(MERGE_TAGS.firstName)} className={tagButtonClass}>
                {MERGE_TAGS.firstName}
              </button>
              {clinicNameAllowed && (
                <>
                  {' or '}
                  <button type="button" onClick={() => copyTag(MERGE_TAGS.clinicName)} className={tagButtonClass}>
                    {MERGE_TAGS.clinicName}
                  </button>
                </>
              )}
              , and each email gets its own.
            </p>
          </div>
          <div className="space-y-2">
            <p className={cn(labelClass, 'flex items-center gap-2')}>Sign-off <NewTag since={CAMPAIGN_TOOLS_SINCE} /></p>
            <Choices
              label="Sign-off"
              value={content.signOffMode ?? 'team'}
              options={SIGN_OFF_CHOICES}
              onChange={(id) =>
                setContent((c) => ({
                  ...c,
                  signOffMode: id === 'team' ? undefined : id,
                  ...(id === 'custom' && !c.signOffName ? { signOffName: overview?.adminName ?? '' } : {}),
                }))
              }
            />
            {content.signOffMode === 'custom' && (
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="mk-so-closing" className={hintClass}>Closing</Label>
                  <Input id="mk-so-closing" maxLength={60} value={content.signOffClosing ?? ''} onChange={(e) => set('signOffClosing')(e.target.value)} placeholder="Warmly" className={inputClass} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="mk-so-name" className={hintClass}>Name</Label>
                  <Input id="mk-so-name" maxLength={80} value={content.signOffName ?? ''} onChange={(e) => set('signOffName')(e.target.value)} className={inputClass} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="mk-so-role" className={hintClass}>Role (optional)</Label>
                  <Input id="mk-so-role" maxLength={120} value={content.signOffRole ?? ''} onChange={(e) => set('signOffRole')(e.target.value)} placeholder="e.g. Clinical Lead, Rehabify" className={inputClass} />
                </div>
              </div>
            )}
          </div>
          <div className="grid gap-4 rounded-xl bg-rh-canvas p-4 dark:bg-white/[0.04] sm:grid-cols-2">
            <SizeSlider id="mk-text-size" label="Message size" value={content.textSize} rule={TEXT_SIZE} onChange={(textSize) => setContent((c) => ({ ...c, textSize }))} />
            <SizeSlider id="mk-heading-size" label="Heading size" value={content.headingSize} rule={HEADING_SIZE} onChange={(headingSize) => setContent((c) => ({ ...c, headingSize }))} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="mk-cta-label" className={labelClass}>Button text <span className="font-normal text-neutral-400">(optional)</span></Label>
              <Input id="mk-cta-label" maxLength={60} value={content.ctaLabel} onChange={(e) => set('ctaLabel')(e.target.value)} placeholder="e.g. Book a session" className={inputClass} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mk-cta-url" className={labelClass}>Button link</Label>
              <Input id="mk-cta-url" inputMode="url" value={content.ctaUrl} onChange={(e) => set('ctaUrl')(e.target.value)} placeholder="https://" className={inputClass} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mk-image" className={labelClass}>Picture at the top <span className="font-normal text-neutral-400">(optional)</span></Label>
            <div className="flex gap-2">
              <Input
                id="mk-image"
                inputMode="url"
                value={content.imageUrl}
                onChange={(e) => set('imageUrl')(e.target.value)}
                placeholder="Upload one, or paste a link: https://…"
                className={cn(inputClass, 'min-w-0 flex-1')}
              />
              <input ref={imageInput} type="file" accept={EMAIL_IMAGE_ACCEPT} className="hidden" onChange={(e) => pickTopImage(e.target.files?.[0])} />
              <Button type="button" variant="ghost" onClick={() => imageInput.current?.click()} disabled={uploading} className={cn(softButtonClass, 'shrink-0 gap-1.5')}>
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Upload
              </Button>
              {content.imageUrl ? (
                <Button type="button" variant="ghost" aria-label="Remove the picture" onClick={() => setContent((c) => ({ ...c, imageUrl: '', imageLinkUrl: '' }))} className={cn(softButtonClass, 'shrink-0 px-3')}>
                  <X className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
            <p className={hintClass}>PNG, JPG or GIF, up to 5 MB. Pictures can also go anywhere in the message: use the picture button above it.</p>
          </div>
          {content.imageUrl ? (
            <div className="space-y-1.5">
              <Label htmlFor="mk-image-link" className={labelClass}>When someone clicks the picture, open <span className="font-normal text-neutral-400">(optional)</span></Label>
              <Input
                id="mk-image-link"
                inputMode="url"
                value={content.imageLinkUrl}
                onChange={(e) => set('imageLinkUrl')(e.target.value)}
                placeholder="https://physioaroundme.com/…"
                className={inputClass}
              />
            </div>
          ) : null}
        </section>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className={hintClass}>
            {overview
              ? `Each person gets their own email through Amazon SES and can unsubscribe in one click. ${overview.directSentToday.toLocaleString()} of ${overview.directDailyLimit.toLocaleString()} campaign emails sent today.`
              : ''}
            <span aria-live="polite" className={cn('mt-1 block font-medium', saveState === 'error' ? 'text-red-700 dark:text-red-300' : 'text-rh-ink dark:text-white')}>
              {saveState === 'saving' && 'Saving draft…'}
              {saveState === 'saved' && (key === savedKey.current ? 'Draft saved' : 'Saving draft…')}
              {saveState === 'error' && `Draft not saved. ${saveError}`}
            </span>
          </p>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              variant="ghost"
              onClick={test}
              disabled={testing || !(content.subject.trim() && content.heading.trim() && hasMessage)}
              className={softButtonClass}
            >
              {testing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Send me a test
            </Button>
            <Button variant="ghost" onClick={() => setScheduling(true)} disabled={!ready} className={cn(softButtonClass, 'gap-1.5')}>
              <CalendarClock className="h-4 w-4" /> Schedule <NewTag since={CAMPAIGN_TOOLS_SINCE} />
            </Button>
            <Button onClick={() => setConfirming(true)} disabled={!ready} className={primaryButtonClass}>
              Send to {count} {count === 1 ? 'person' : 'people'}
            </Button>
          </div>
        </div>
      </div>

      {/* Live preview: the same HTML the send uses */}
      <aside className="lg:sticky lg:top-6 lg:self-start">
        <div className={cn(cardClass, 'overflow-hidden')}>
          <div className="flex items-center justify-between border-b border-black/[0.05] px-4 py-3 dark:border-white/[0.06]">
            <p className="text-sm font-semibold text-rh-ink dark:text-white">Preview</p>
            <div className="inline-flex rounded-lg bg-rh-canvas p-0.5 dark:bg-white/[0.06]" role="group" aria-label="Preview size">
              {(['desktop', 'phone'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={device === d}
                  onClick={() => setDevice(d)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium capitalize',
                    device === d ? 'bg-white text-rh-ink shadow-sm dark:bg-rh-ink-3 dark:text-white' : 'text-neutral-500'
                  )}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
          <div className="border-b border-black/[0.05] px-4 py-3 dark:border-white/[0.06]">
            <p className="truncate text-sm font-semibold text-rh-ink dark:text-white">{content.subject ? fillMergeTags(content.subject, SAMPLE) : 'Subject line'}</p>
            <p className="truncate text-xs text-neutral-500">{fillMergeTags(content.previewText || content.heading || 'Preview text', SAMPLE)}</p>
          </div>
          <div className="flex justify-center bg-rh-canvas p-3 dark:bg-black/20">
            <iframe
              title="Email preview"
              srcDoc={preview}
              sandbox=""
              className={cn('h-[620px] rounded-xl border-0 bg-white transition-[width] duration-300', device === 'phone' ? 'w-[360px] max-w-full' : 'w-full')}
            />
          </div>
        </div>
      </aside>

      <ScheduleDialog
        open={scheduling}
        onOpenChange={setScheduling}
        audienceText={audience === 'individual' ? `${count} ${count === 1 ? 'person' : 'people'}` : AUDIENCE_LABEL[audience].toLowerCase()}
        isGroup={audience !== 'individual'}
        plan={draft?.plan}
        onSchedule={schedule}
      />
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Send to ${count} ${count === 1 ? 'person' : 'people'}?`}
        description={
          (audience === 'individual'
            ? 'They go out within a minute.'
            : namesClinic
              ? `"${content.subject}" goes to each clinic owner on its own, with their clinic's name filled in.`
              : `"${content.subject}" goes to ${AUDIENCE_LABEL[audience].toLowerCase()}, one email per person, about 8 a second (1,000 people take about 2 minutes).`) +
          (overToday > 0 ? ` ${overToday} will go out tomorrow to stay within today's sending limit.` : '')
        }
        confirmLabel="Send now"
        onConfirm={send}
      />
    </div>
  )
}
