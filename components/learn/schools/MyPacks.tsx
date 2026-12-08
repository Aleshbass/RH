'use client'

/** Exams set by the learner's school or group (exam packs), on /progress and the Learn home. */

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { ClipboardCheck, Clock, Loader2 } from '@/components/icons'
import { cn } from '@/lib/utils'
import { pillLime } from '../shared'
import { errorText } from '../social/socialApi'
import { examPath } from '../exams/examApi'
import { schoolApi, type MyPack } from './schoolApi'

function closes(ms: number) {
  const days = Math.ceil((ms - Date.now()) / 86_400_000)
  if (days <= 0) return 'closes today'
  if (days === 1) return 'closes tomorrow'
  return `closes in ${days} days`
}

function PackRow({ pack }: { pack: MyPack }) {
  const start = useMutation(schoolApi.startPack)
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const a = pack.attempt
  return (
    <li className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-rh-ink">{pack.title}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-rh-ink/50">
          <span>{pack.from}</span>
          <span>· {pack.questions} questions</span>
          {pack.timeLimitMin > 0 && (
            <span className="inline-flex items-center gap-1">
              · <Clock className="h-3 w-3" /> {pack.timeLimitMin} min
            </span>
          )}
          <span>· {pack.closed ? 'closed' : closes(pack.closesAt)}</span>
        </span>
      </span>
      {a ? (
        <Link href={examPath(a.id)} className="shrink-0 text-sm font-semibold text-rh-ink underline-offset-4 hover:underline">
          {a.status === 'open' ? 'Carry on' : a.status === 'marking' ? 'Being marked' : `${a.passed ? 'Passed' : 'Not passed'} · ${a.scorePct ?? 0}%`}
        </Link>
      ) : pack.closed ? (
        <span className="shrink-0 text-sm text-rh-ink/45">Missed</span>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              router.push(examPath(await start({ packId: pack.id })))
            } catch (err) {
              toast.error(errorText(err, 'Couldn’t start the exam.'))
              setBusy(false)
            }
          }}
          className={cn(pillLime, 'h-10 shrink-0 px-5 text-sm')}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Start'}
        </button>
      )}
    </li>
  )
}

export function MyPacks({ className }: { className?: string }) {
  const packs = useQuery(schoolApi.myPacks, {})
  if (!packs || packs.length === 0) return null
  return (
    <section className={cn('rounded-3xl border border-rh-ink/[0.07] bg-white p-5', className)}>
      <h2 className="flex items-center gap-2 text-lg font-semibold text-rh-ink">
        <ClipboardCheck className="h-4 w-4" /> Exams from your school
      </h2>
      <p className="mt-0.5 text-sm text-rh-ink/55">One sitting each. Your lecturer sees your result.</p>
      <ul className="mt-2 divide-y divide-rh-ink/[0.06]">
        {packs.map((p) => (
          <PackRow key={p.id} pack={p} />
        ))}
      </ul>
    </section>
  )
}
