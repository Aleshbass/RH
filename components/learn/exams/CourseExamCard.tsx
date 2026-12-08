'use client'

/**
 * The final exam and certificate on a course's page (My learning): locked until every lesson is
 * done, then start or carry on, the result, the retry wait, and claiming the course certificate
 * (drawn like the MSK Specialist Program one, checkable at /verify/<code>).
 */

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { toast } from 'sonner'
import { Award, ClipboardCheck, Clock, Loader2, Lock } from '@/components/icons'
import type { verifyCertificate } from '@/convex/learn'
import type { Id } from '@/convex/_generated/dataModel'
import type { QueryResult } from '@/lib/convexUntyped'
import { errorMessage } from '@/components/partners/portal/shared'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'
import { displayFont, pillInk, pillLime } from '../shared'
import { CertificateActions, CertificatePreview, useCertificate } from '../course/Certificate'
import { examApi, examPath, type CourseExamState } from './examApi'

type Verified = QueryResult<typeof verifyCertificate>
const verifyRef = makeFunctionReference<'query', { code: string }, Verified>('learn:verifyCertificate')

function when(ms: number) {
  return new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

function CertificateBlock({ code }: { code: string }) {
  const data = useQuery(verifyRef, { code })
  const valid = data && data.state === 'valid' ? data : null
  const cert = valid
    ? {
        name: valid.name,
        code: valid.code,
        programTitle: valid.programTitle,
        cohortLabel: valid.cohortLabel,
        dateRange: valid.dateRange,
        duration: valid.duration,
        issuedAt: valid.issuedAt,
        signatoryName: valid.signatoryName,
        signatoryTitle: valid.signatoryTitle,
        signatures: valid.signatures,
        note: valid.note,
      }
    : null
  const { svg, src, failed } = useCertificate(cert)
  return (
    <div className="mt-5">
      <CertificatePreview src={src} failed={failed} />
      {cert && (
        <div className="mt-4">
          <CertificateActions svg={svg} data={cert} />
        </div>
      )}
    </div>
  )
}

function Claim({ courseId, suggested }: { courseId: Id<'learnVideoCourses'>; suggested: string }) {
  const claim = useMutation(examApi.claimCertificate)
  const [name, setName] = useState(suggested)
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="mt-5 rounded-3xl bg-rh-cream p-4 sm:p-5"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        try {
          await claim({ courseId, name })
          playSound('certified')
          toast.success('Your certificate is ready.')
        } catch (err) {
          toast.error(errorMessage(err, 'Couldn’t issue the certificate. Try again.'))
        } finally {
          setBusy(false)
        }
      }}
    >
      <label htmlFor="cert-name" className="text-sm font-semibold text-rh-ink">
        Your name, as it should appear on the certificate
      </label>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input
          id="cert-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          className="h-12 min-w-0 flex-1 rounded-full border border-rh-ink/10 bg-white px-4 text-base text-rh-ink outline-none focus:border-rh-ink/40"
        />
        <button type="submit" disabled={busy || name.trim().length < 3} className={cn(pillLime, 'h-12 px-6')}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Claim certificate'}
        </button>
      </div>
      <p className="mt-2 text-xs text-rh-ink/50">Check the spelling: the name can’t be changed after claiming.</p>
    </form>
  )
}

export function CourseExamCard({ courseId, suggestedName }: { courseId: Id<'learnVideoCourses'>; suggestedName?: string }) {
  const state = useQuery(examApi.courseState, { courseId })
  const startFinal = useMutation(examApi.startFinal)
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  if (!state || (!state.final && !state.certificate)) return null
  const final = state.final as NonNullable<CourseExamState['final']> | null
  const now = Date.now()

  const start = async () => {
    setBusy(true)
    try {
      const id = await startFinal({ courseId })
      router.push(examPath(id))
    } catch (err) {
      toast.error(errorMessage(err, 'Couldn’t start the exam. Try again.'))
      setBusy(false)
    }
  }

  let action: ReactNode = null
  let note: string | null = null
  if (final) {
    if (final.openAttemptId) {
      action = (
        <Link href={examPath(final.openAttemptId)} className={cn(pillLime, 'h-12 px-6')}>
          Carry on with the exam
        </Link>
      )
    } else if (final.markingAttemptId) {
      action = (
        <Link href={examPath(final.markingAttemptId)} className={cn(pillInk, 'h-12 px-6')}>
          <Loader2 className="h-4 w-4 animate-spin" /> Being marked
        </Link>
      )
    } else if (final.passed) {
      note = `Passed${final.bestPct !== null ? ` with ${final.bestPct}%` : ''}.`
      if (final.lastAttemptId) {
        action = (
          <Link href={examPath(final.lastAttemptId)} className="text-sm font-semibold text-rh-ink underline-offset-4 hover:underline">
            See your answers
          </Link>
        )
      }
    } else if (!final.ready) {
      note = 'The exam is being prepared. Check back soon.'
    } else if (!final.unlocked) {
      action = (
        <span className={cn(pillInk, 'h-12 cursor-not-allowed px-6 opacity-50')}>
          <Lock className="h-4 w-4" /> Finish {final.lessonsLeft} more {final.lessonsLeft === 1 ? 'lesson' : 'lessons'} to unlock
        </span>
      )
    } else if (final.attemptsLeft === 0) {
      note = 'You’ve used all your tries. Ask the Rehabify team if you need another.'
    } else if (final.nextTryAt && final.nextTryAt > now) {
      note = `You can try again from ${when(final.nextTryAt)}. Revise what you missed first.`
    } else {
      action = (
        <button type="button" onClick={() => void start()} disabled={busy} className={cn(pillLime, 'h-12 px-6')}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : final.attemptsUsed > 0 ? 'Try again' : 'Start the final exam'}
        </button>
      )
    }
  }

  return (
    <section className="mt-5 rounded-[1.75rem] bg-white p-6 shadow-soft sm:p-8">
      <div className="flex items-start gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-rh-ink text-rh-lime">
          {state.certificate ? <Award className="h-5 w-5" /> : <ClipboardCheck className="h-5 w-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className={cn('text-2xl tracking-tight text-rh-ink', displayFont)}>{state.certificate ? 'Your certificate' : 'Final exam'}</h2>
          {final && (
            <p className="mt-1 text-sm leading-6 text-rh-ink/60">
              {final.questions} questions{final.written ? `, ${final.written} written case${final.written === 1 ? '' : 's'}` : ''} · pass mark{' '}
              {state.settings.passMark}%
              {state.settings.timeLimitMin ? (
                <>
                  {' '}
                  · <Clock className="mb-0.5 inline h-3 w-3" /> {state.settings.timeLimitMin} min
                </>
              ) : null}{' '}
              · {final.attemptsLeft} of {state.settings.maxAttempts} {state.settings.maxAttempts === 1 ? 'try' : 'tries'} left
              {state.settings.certificate ? ' · passing earns a certificate' : ''}
            </p>
          )}
        </div>
      </div>
      {note && <p className="mt-4 text-[15px] leading-6 text-rh-ink/75">{note}</p>}
      {action && <div className="mt-5 flex flex-wrap items-center gap-3">{action}</div>}
      {state.certificate ? (
        <CertificateBlock code={state.certificate.code} />
      ) : state.canClaim ? (
        <Claim courseId={courseId} suggested={suggestedName ?? ''} />
      ) : null}
    </section>
  )
}
