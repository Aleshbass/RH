'use client'

import { useState } from 'react'
import Image from 'next/image'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { FileText, Plus, Printer } from '@/components/icons'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { Field, FormDrawer, inputClass, rowClass, selectClass } from '@/components/clinic/formKit'
import { EmptyState, Panel, StatusBadge } from '@/components/clinic/ui'
import { errorText } from '@/components/clinic/hmo/hmoApi'
import { ReportPrintPortal } from '@/components/reports/ReportPrintPortal'
import { playSound } from '@/lib/sounds'

export type LetterTemplate = { _id: Id<'clinicLetterTemplates'>; title: string; body: string; active: boolean }
type Letter = { _id: Id<'clinicLetters'>; title: string; recipient: string | null; body: string; signedByName: string | null; createdAt: number; voided: boolean }
type Context = {
  values: Record<string, string>
  signers: { id: Id<'users'>; name: string; isOwner: boolean }[]
  letterhead: { name: string; address: string | null; phone: string | null; email: string | null; logoUrl: string | null; registrationNumber: string | null }
}

export const lettersApi = {
  listTemplates: makeFunctionReference<'query', Record<string, never>, LetterTemplate[] | null>('clinicLetters:listTemplates'),
  saveTemplate: makeFunctionReference<
    'mutation',
    { templateId?: Id<'clinicLetterTemplates'>; title: string; body: string; active?: boolean },
    { templateId: Id<'clinicLetterTemplates'> }
  >('clinicLetters:saveTemplate'),
  addStarterTemplates: makeFunctionReference<'mutation', Record<string, never>, { added: number }>('clinicLetters:addStarterTemplates'),
  getLetterContext: makeFunctionReference<'query', { patientId: Id<'users'> }, Context | null>('clinicLetters:getLetterContext'),
  listLetters: makeFunctionReference<'query', { patientId: Id<'users'> }, Letter[] | null>('clinicLetters:listLetters'),
  saveLetter: makeFunctionReference<
    'mutation',
    { patientId: Id<'users'>; templateId?: Id<'clinicLetterTemplates'>; title: string; recipient?: string; body: string; signedById?: Id<'users'> },
    { letterId: Id<'clinicLetters'> }
  >('clinicLetters:saveLetter'),
  voidLetter: makeFunctionReference<'mutation', { letterId: Id<'clinicLetters'> }, { success: boolean }>('clinicLetters:voidLetter'),
}

/** {{patient_name}} and friends, from the record; unknown ones are left as they are. */
const fill = (body: string, values: Record<string, string>) => body.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (match, key: string) => values[key] ?? match)

/** The letter on the clinic's letterhead, for printing or saving as a PDF. */
function LetterPaper({ letter, letterhead }: { letter: { title: string; recipient: string | null; body: string; signedByName: string | null; createdAt: number }; letterhead: Context['letterhead'] }) {
  return (
    <div style={{ fontFamily: 'Georgia, "Times New Roman", serif', color: '#111', fontSize: 13, lineHeight: 1.6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, borderBottom: '2px solid #111', paddingBottom: 10, marginBottom: 20 }}>
        {letterhead.logoUrl && <Image src={letterhead.logoUrl} alt="" width={56} height={56} unoptimized style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8 }} />}
        <div>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{letterhead.name}</div>
          <div style={{ fontSize: 11, color: '#444' }}>{[letterhead.address, letterhead.phone, letterhead.email].filter(Boolean).join(' · ')}</div>
          {letterhead.registrationNumber && <div style={{ fontSize: 11, color: '#444' }}>Reg. no. {letterhead.registrationNumber}</div>}
        </div>
      </div>
      <p style={{ textAlign: 'right' }}>{format(letter.createdAt, 'd MMMM yyyy')}</p>
      {letter.recipient && <p style={{ whiteSpace: 'pre-line' }}>{letter.recipient}</p>}
      <p style={{ fontWeight: 700, marginTop: 12 }}>{letter.title}</p>
      <p style={{ whiteSpace: 'pre-line' }}>{letter.body}</p>
      <div style={{ marginTop: 40 }}>
        <div style={{ borderTop: '1px solid #111', width: 220, paddingTop: 4 }}>{letter.signedByName ?? 'Signature'}</div>
        <div style={{ fontSize: 11, color: '#444' }}>{letter.signedByName ? `Physiotherapist, ${letterhead.name}` : letterhead.name}</div>
      </div>
    </div>
  )
}

/** A patient's letters on their clinic record: write one from a template, print, keep a copy. */
export function LettersPanel({ patientId, patientName }: { patientId: Id<'users'>; patientName: string }) {
  const { requireFullAccess } = useClinicAccess()
  const letters = useQuery(lettersApi.listLetters, { patientId })
  const context = useQuery(lettersApi.getLetterContext, { patientId })
  const templates = useQuery(lettersApi.listTemplates, {})
  const save = useMutation(lettersApi.saveLetter)
  const voidLetter = useMutation(lettersApi.voidLetter)
  const [writing, setWriting] = useState(false)
  const [draft, setDraft] = useState({ templateId: '', title: '', recipient: '', body: '', signedById: '' })
  const [busy, setBusy] = useState(false)
  const [printing, setPrinting] = useState<Letter | null>(null)

  if (letters === undefined || context === undefined) return <Skeleton className="h-32 rounded-3xl bg-pt-sunken" />
  if (letters === null || context === null) return null

  const start = () =>
    requireFullAccess('Write a letter', () => {
      setDraft({ templateId: '', title: '', recipient: '', body: '', signedById: context.signers[0]?.id ?? '' })
      setWriting(true)
    })
  const applyTemplate = (id: string) => {
    const t = (templates ?? []).find((x) => x._id === id)
    setDraft((d) => ({ ...d, templateId: id, title: t?.title ?? d.title, body: t ? fill(t.body, context.values) : d.body }))
  }

  const print = (letter: Letter) => {
    setPrinting(letter)
    // The print copy renders first, then the print window opens
    setTimeout(() => window.print(), 300)
  }

  const submit = async (andPrint: boolean) => {
    setBusy(true)
    try {
      await save({
        patientId,
        templateId: (draft.templateId || undefined) as Id<'clinicLetterTemplates'> | undefined,
        title: draft.title,
        recipient: draft.recipient || undefined,
        body: draft.body,
        signedById: (draft.signedById || undefined) as Id<'users'> | undefined,
      })
      playSound('success')
      toast.success('Letter saved on their record')
      setWriting(false)
      if (andPrint) {
        const signer = context.signers.find((s) => s.id === draft.signedById)
        print({ _id: '' as Id<'clinicLetters'>, title: draft.title, recipient: draft.recipient || null, body: draft.body, signedByName: signer?.name ?? null, createdAt: Date.now(), voided: false })
      }
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not save the letter.'))
    } finally {
      setBusy(false)
    }
  }

  const active = (templates ?? []).filter((t) => t.active)
  return (
    <>
      <Panel
        title="Letters"
        description="Sick notes, letters to doctors and HMOs, on your letterhead."
        actions={
          <Button size="sm" variant="outline" className="h-9" onClick={start}>
            <Plus className="mr-1.5 h-4 w-4" />
            Write a letter
          </Button>
        }
      >
        {letters.length === 0 ? (
          <EmptyState icon={<FileText />} title="No letters yet" description="Start from a template: it fills in their name, condition and visits for you." />
        ) : (
          <ul className="divide-y divide-pt-line">
            {letters.map((letter) => (
              <li key={letter._id} className={rowClass}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-medium text-pt-ink">{letter.title}</p>
                    {letter.voided && <StatusBadge>Withdrawn</StatusBadge>}
                  </div>
                  <p className="truncate text-xs text-pt-muted">
                    {format(letter.createdAt, 'd MMM yyyy')}
                    {letter.signedByName ? ` · signed by ${letter.signedByName}` : ''}
                    {letter.recipient ? ` · to ${letter.recipient.split('\n')[0]}` : ''}
                  </p>
                </div>
                {!letter.voided && (
                  <>
                    <Button size="sm" variant="outline" className="h-8" onClick={() => print(letter)}>
                      <Printer className="mr-1 h-3.5 w-3.5" />
                      Print
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 text-pt-muted"
                      onClick={() =>
                        requireFullAccess('Withdraw letter', async () => {
                          if (!window.confirm('Mark this letter as withdrawn? It stays on the record.')) return
                          await voidLetter({ letterId: letter._id })
                          toast.success('Letter withdrawn')
                        })
                      }
                    >
                      Withdraw
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <FormDrawer
        open={writing}
        onClose={() => setWriting(false)}
        title="Write a letter"
        description={patientName}
        submitLabel="Save and print"
        onSubmit={() => void submit(true)}
        busy={busy}
        disabled={!draft.title.trim() || !draft.body.trim()}
        wide
        extraFooter={
          <Button variant="outline" disabled={busy || !draft.title.trim() || !draft.body.trim()} onClick={() => void submit(false)}>
            Save only
          </Button>
        }
      >
        <Field label="Start from" hint={active.length === 0 ? 'Add ready-made templates on the Forms page (Letter templates).' : undefined}>
          <select value={draft.templateId} onChange={(e) => applyTemplate(e.target.value)} className={selectClass}>
            <option value="">A blank letter</option>
            {active.map((t) => (
              <option key={t._id} value={t._id}>
                {t.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Title">
          <Input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className={inputClass} />
        </Field>
        <Field label="To (optional)">
          <Textarea value={draft.recipient} onChange={(e) => setDraft({ ...draft, recipient: e.target.value })} rows={2} placeholder={'e.g. Dr A. Bello\nLagoon Hospital, Ikoyi'} />
        </Field>
        <Field label="Letter" hint="Replace any ............ before printing.">
          <Textarea value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} rows={14} className="font-serif text-sm" />
        </Field>
        <Field label="Signed by">
          <select value={draft.signedById} onChange={(e) => setDraft({ ...draft, signedById: e.target.value })} className={selectClass}>
            <option value="">No name (sign by hand)</option>
            {context.signers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.isOwner ? ' (owner)' : ''}
              </option>
            ))}
          </select>
        </Field>
      </FormDrawer>

      {printing && (
        <ReportPrintPortal>
          <LetterPaper letter={printing} letterhead={context.letterhead} />
        </ReportPrintPortal>
      )}
    </>
  )
}
