'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { CheckCircle, Dumbbell, HeartPulse, ShieldAlert, ShieldCheck, TrendingUp } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { AdminPage, ConfirmDialog, EmptyState, FilterChips, PageHeader, Panel, StatTile, StatusBadge, tableWrapClass } from '@/components/admin/ui'
import { PatientSheet } from '@/components/admin/patients/PatientSheet'
import { selfGuidedRefs, type AdminOverview, type EnrolmentStatus } from '@/components/selfGuided/refs'
import { cn } from '@/lib/utils'

const when = (t: number) => format(t, 'd MMM yyyy')
const errorText = (e: unknown) => {
  const data = (e as { data?: unknown })?.data
  return typeof data === 'string' ? data : 'Something went wrong. Please try again.'
}

const STATUS: Record<EnrolmentStatus, { label: string; tone: 'green' | 'teal' | 'red' | 'neutral' }> = {
  active: { label: 'On it', tone: 'teal' },
  completed: { label: 'Finished', tone: 'green' },
  referred: { label: 'Sent to a physio', tone: 'red' },
  stopped: { label: 'Stopped', tone: 'neutral' },
}

/**
 * Admin › Self-guided (convex/selfGuided.ts): the switch that offers self-guided programmes to
 * patients, the clinical sign-off for each programme's content, and who is on one.
 */
export default function SelfGuidedAdminPage() {
  const data = useQuery(selfGuidedRefs.adminOverview, {})
  const setEnabled = useMutation(selfGuidedRefs.adminSetEnabled)
  const [patientId, setPatientId] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | EnrolmentStatus>('all')

  if (data === undefined) {
    return (
      <AdminPage>
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-96 w-full" />
      </AdminPage>
    )
  }

  const signedCount = data.programmes.filter((p) => p.signOff?.current).length
  const rows = data.enrolments.filter((row) => filter === 'all' || row.status === filter)

  const toggle = async (enabled: boolean) => {
    try {
      await setEnabled({ enabled })
      toast.success(enabled ? 'Self-guided programmes are on for patients' : 'Self-guided programmes are off')
    } catch (e) {
      toast.error(errorText(e))
    }
  }

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Patients"
        title="Self-guided programmes"
        description="Six-week exercise programmes patients follow on their own, with a safety check and weekly check-ins. Free while we pilot it."
      />

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-rh-ink dark:text-white">Offer self-guided programmes to patients</p>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              {data.enabled
                ? signedCount > 0
                  ? `On: patients see the ${signedCount === 1 ? 'programme' : `${signedCount} programmes`} signed off below.`
                  : 'On, but no programme is signed off yet, so patients don’t see anything.'
                : 'Off: patients don’t see Self-guided. Patients already on a programme carry on.'}
            </p>
          </div>
          <Switch checked={data.enabled} onCheckedChange={(on) => void toggle(on)} aria-label="Offer self-guided programmes" />
        </div>
      </Panel>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="On a programme" value={data.counts.active} icon={Dumbbell} />
        <StatTile label="Finished" value={data.counts.completed} icon={CheckCircle} tone="mint" />
        <StatTile
          label="Sent to a physio"
          value={data.counts.referred}
          icon={ShieldAlert}
          tone={data.counts.referred > 0 ? 'attention' : 'neutral'}
          info="Pain went up, didn't improve, or reached 7/10. They're in Patients looking for care until someone helps them book."
        />
        <StatTile label="Stopped" value={data.counts.stopped} icon={HeartPulse} tone="neutral" info="Stopped by the patient, or paused after 3 weeks without a check-in." />
      </div>

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-rh-ink dark:text-white">Clinical sign-off</h2>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            A clinical lead reads each programme and signs it off. Only signed-off programmes are offered. If the content changes, the
            sign-off lapses and it needs signing again.
          </p>
        </div>
        <div className="grid gap-4 xl:grid-cols-3">
          {data.programmes.map((programme) => (
            <ProgrammeReview key={programme.key} programme={programme} />
          ))}
        </div>
        <SafetyRules data={data} />
      </section>

      <Panel
        title="Patients"
        description="Newest first. Open a row to see their record."
        actions={
          <FilterChips
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All', count: data.enrolments.length },
              { value: 'active', label: 'On it', count: data.enrolments.filter((r) => r.status === 'active').length },
              { value: 'referred', label: 'Sent to a physio', count: data.enrolments.filter((r) => r.status === 'referred').length },
              { value: 'completed', label: 'Finished', count: data.enrolments.filter((r) => r.status === 'completed').length },
              { value: 'stopped', label: 'Stopped', count: data.enrolments.filter((r) => r.status === 'stopped').length },
            ]}
          />
        }
      >
        {rows.length === 0 ? (
          <EmptyState icon={<Dumbbell />} title="Nobody yet" description="Patients who start a self-guided programme show here." />
        ) : (
          <div className={tableWrapClass}>
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="py-2 pr-3">Patient</th>
                  <th className="py-2 pr-3">Programme</th>
                  <th className="py-2 pr-3">Week</th>
                  <th className="py-2 pr-3">Pain</th>
                  <th className="py-2 pr-3">Last check-in</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="cursor-pointer border-b" onClick={() => setPatientId(row.patientId)}>
                    <td className="py-2.5 pr-3">
                      <span className="block font-medium text-rh-ink dark:text-white">{row.patientName}</span>
                      {row.patientNumber && <span className="block text-xs text-neutral-500">{row.patientNumber}</span>}
                    </td>
                    <td className="py-2.5 pr-3">
                      {row.programme}
                      <span className="block text-xs text-neutral-500">Started {when(row.startedAt)}</span>
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums">
                      {row.week} <span className="text-xs text-neutral-500">· stage {row.phase}</span>
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums">
                      {row.baselinePain}
                      {row.latestPain !== null && row.latestPain !== row.baselinePain ? ` → ${row.latestPain}` : ''}/10
                    </td>
                    <td className="py-2.5 pr-3">{row.lastCheckInAt ? when(row.lastCheckInAt) : '—'}</td>
                    <td className="py-2.5">
                      <StatusBadge tone={STATUS[row.status].tone}>{STATUS[row.status].label}</StatusBadge>
                      {row.endReason && row.status !== 'active' && <span className="mt-0.5 block text-xs text-neutral-500">{row.endReason}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {data.refused.length > 0 && (
        <Panel title="Couldn't start (last 30 days)" description="The safety check or their pain score said a physio should see them first. Each is in Patients looking for care.">
          <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {data.refused.map((row) => (
              <li key={row.id}>
                <button type="button" onClick={() => setPatientId(row.patientId)} className="flex w-full flex-wrap items-start justify-between gap-2 py-2.5 text-left">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-rh-ink dark:text-white">
                      {row.patientName} {row.patientNumber && <span className="text-xs font-normal text-neutral-500">· {row.patientNumber}</span>}
                    </span>
                    <span className="block text-xs text-neutral-500">
                      {row.programme}: {row.reason}
                    </span>
                  </span>
                  <span className="text-xs text-neutral-500">{when(row.at)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <PatientSheet patientId={patientId} onClose={() => setPatientId(null)} />
    </AdminPage>
  )
}

function ProgrammeReview({ programme }: { programme: AdminOverview['programmes'][number] }) {
  const signOff = useMutation(selfGuidedRefs.adminSignOff)
  const [confirm, setConfirm] = useState<'sign' | 'withdraw' | null>(null)
  const missing3d = programme.phases.flatMap((p) => p.exercises).filter((e) => !e.animationApproved)
  const signed = programme.signOff?.current === true

  const run = async (signedNow: boolean) => {
    try {
      await signOff({ key: programme.key, signed: signedNow })
      toast.success(signedNow ? `${programme.title} signed off` : `Sign-off withdrawn for ${programme.title}`)
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setConfirm(null)
    }
  }

  return (
    <Panel
      title={programme.title}
      description={programme.summary}
      actions={
        signed ? (
          <StatusBadge tone="green">Signed off</StatusBadge>
        ) : programme.signOff ? (
          <StatusBadge tone="amber">Content changed</StatusBadge>
        ) : (
          <StatusBadge tone="amber">Draft</StatusBadge>
        )
      }
    >
      <div className="space-y-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Suits</p>
          <p className="text-sm text-rh-ink dark:text-neutral-200">{programme.forWho.join(' · ')}</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Extra safety questions</p>
          <ul className="mt-0.5 list-disc pl-5 text-sm text-rh-ink dark:text-neutral-200">
            {programme.extraChecks.map((check) => (
              <li key={check.id}>{check.text}</li>
            ))}
          </ul>
        </div>
        {programme.phases.map((phase) => (
          <div key={phase.number} className="rounded-xl bg-neutral-50 p-3 dark:bg-white/[0.04]">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-rh-ink dark:text-white">
              {phase.number > 1 && <TrendingUp className="h-3.5 w-3.5 text-neutral-500" />}
              Weeks {phase.weeks[0]} to {phase.weeks[1]}: {phase.title}
            </p>
            <p className="text-xs text-neutral-500">{phase.aim}</p>
            <ul className="mt-2 space-y-1">
              {phase.exercises.map((exercise) => (
                <li key={exercise.slug} className="text-sm text-rh-ink dark:text-neutral-200">
                  {exercise.name} <span className="text-xs text-neutral-500">· {exercise.dose}</span>
                  {exercise.note && <span className="block text-xs text-neutral-500">{exercise.note}</span>}
                  {!exercise.inLibrary ? (
                    <span className="ml-1 text-xs text-[#be123c]">not in the library yet</span>
                  ) : (
                    !exercise.animationApproved && <span className="ml-1 text-xs text-[#b4690e]">3D not approved</span>
                  )}
                </li>
              ))}
            </ul>
            <ul className="mt-2 space-y-0.5">
              {phase.tips.map((tip) => (
                <li key={tip} className="text-xs text-neutral-500">
                  Tip: {tip}
                </li>
              ))}
            </ul>
          </div>
        ))}
        {missing3d.length > 0 && (
          <p className="text-xs text-neutral-500">
            Patients see steps and a picture, not the 3D animation, for exercises whose 3D isn&apos;t approved yet (3D exercise library).
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.05] pt-3 dark:border-white/[0.06]">
          <p className="text-xs text-neutral-500">
            {programme.signOff
              ? `${programme.signOff.current ? 'Signed off' : 'Earlier version signed off'} by ${programme.signOff.byName} on ${when(programme.signOff.at)}`
              : `Version ${programme.version}, not signed off`}
          </p>
          {signed ? (
            <Button variant="outline" size="sm" onClick={() => setConfirm('withdraw')}>
              Withdraw sign-off
            </Button>
          ) : (
            <Button size="sm" className="bg-rh-lime text-rh-ink hover:bg-[#00b80e]" onClick={() => setConfirm('sign')}>
              <ShieldCheck className="mr-1.5 h-4 w-4" />
              Sign off
            </Button>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm === 'sign' ? `Sign off ${programme.title}?` : `Withdraw sign-off for ${programme.title}?`}
        description={
          confirm === 'sign'
            ? 'You confirm, as a clinician, that the exercises, doses, safety questions and stop rules are safe to offer to patients on their own. Your name and the date are recorded.'
            : 'New patients can no longer start it. Patients already on it carry on.'
        }
        confirmLabel={confirm === 'sign' ? 'Sign off' : 'Withdraw'}
        onConfirm={() => void run(confirm === 'sign')}
      />
    </Panel>
  )
}

function SafetyRules({ data }: { data: AdminOverview }) {
  return (
    <Panel title="Safety check and stop rules" description="The same for all three programmes.">
      <div className="grid gap-4 md:grid-cols-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Any “yes” refuses the start</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-rh-ink dark:text-neutral-200">
            {data.generalChecks.map((check) => (
              <li key={check.id}>
                {check.text}
                {check.urgent && <span className="ml-1 text-xs text-[#be123c]">(told to get urgent care)</span>}
              </li>
            ))}
            <li>Pain 7/10 or more today</li>
          </ul>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Stops and sends to a physio</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-rh-ink dark:text-neutral-200">
            {data.stopRules.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
            <li>Pain 7/10 or more logged during any exercise</li>
          </ul>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">Moves up every 2 weeks when</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-rh-ink dark:text-neutral-200">
            <li>They did the exercises on most or some days</li>
            <li>Pain is no higher than at the start, and not worse than last week</li>
            <li>Otherwise they repeat the stage for another week</li>
          </ul>
          <p className="mt-2 text-xs text-neutral-500">Weekly reminders go out; 3 weeks with no check-in pauses the programme.</p>
        </div>
      </div>
    </Panel>
  )
}


