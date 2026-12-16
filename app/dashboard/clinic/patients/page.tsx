'use client'

import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQuery } from 'convex/react'
import { api } from '@/convex/_generated/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ChevronRight, Inbox, Phone, Search, Upload, UserPlus, Users, WhatsApp } from '@/components/icons'
import { ImportPatientsDrawer } from '@/components/clinic/patients/ImportPatientsDrawer'
import { RecordOnlyInvites } from '@/components/clinic/patients/RecordOnlyInvites'
import { JoinStatusChip, needsInvite } from '@/components/patient-join/JoinStatusChip'
import { useSendJoinLink } from '@/components/patient-join/useSendJoinLink'
import type { PatientJoinState } from '@/components/patient-join/refs'
import { differenceInCalendarDays, format } from 'date-fns'
import AddPatientModal from '@/components/clinic/patients/AddPatientModal'
import {
  ReferralInbox,
  ReferralProgressBadge,
  isWaitingReferral,
  type ClinicReferral,
} from '@/components/clinic/patients/ReferralInbox'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { EmptyState, PageShell, Panel, StatusBadge, primaryButtonClass } from '@/components/clinic/ui'
import { RehabifyId } from '@/components/shared/RehabifyId'
import { matchesRehabifyId } from '@/convex/helpers/rehabifyIdFormat'
import { cn } from '@/lib/utils'
import { CLINIC_ADD_PATIENT_EVENT, listenForShortcut } from '@/components/clinic/clinicEvents'

type SourceFilter = 'all' | 'needs-clinician' | 'record-only' | 'invited' | 'referred' | 'clinic'

/** "Needs a clinician", "Record only" and "Not joined yet" only show while someone is in them */
const FILTERS: { value: SourceFilter; label: string; onlyWhenUsed?: boolean }[] = [
  { value: 'all', label: 'All' },
  { value: 'needs-clinician', label: 'Needs a clinician', onlyWhenUsed: true },
  { value: 'record-only', label: 'Record only', onlyWhenUsed: true },
  { value: 'invited', label: 'Not joined yet', onlyWhenUsed: true },
  { value: 'referred', label: 'Referred by Rehabify' },
  { value: 'clinic', label: 'Clinic patients' },
]

/** ?filter=referred (old links used "rehabify"), ?filter=clinic, ?filter=needs-clinician, ?filter=invited, otherwise all */
function parseFilter(value: string | null): SourceFilter {
  if (value === 'referred' || value === 'rehabify' || value === 'referrals') return 'referred'
  if (value === 'clinic' || value === 'needs-clinician' || value === 'record-only' || value === 'invited') return value
  return 'all'
}

/** Keeps the address bar in step (shareable, survives refresh) without a navigation. */
function replaceQuery(changes: Record<string, string | null>) {
  const url = new URL(window.location.href)
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) url.searchParams.delete(key)
    else url.searchParams.set(key, value)
  }
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
}

type CareStatus = 'active' | 'paused' | 'discharged'
type StatusFilter = CareStatus | 'all'

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'active', label: 'In care' },
  { value: 'paused', label: 'Paused' },
  { value: 'discharged', label: 'Discharged' },
  { value: 'all', label: 'All' },
]

// How each status filter reads in a sentence, e.g. "3 discharged patients"
const STATUS_NOUN: Record<StatusFilter, { one: string; many: string }> = {
  active: { one: 'patient in care', many: 'patients in care' },
  paused: { one: 'paused patient', many: 'paused patients' },
  discharged: { one: 'discharged patient', many: 'discharged patients' },
  all: { one: 'patient', many: 'patients' },
}

const SOURCE_SUFFIX: Record<SourceFilter, string> = {
  all: '',
  'needs-clinician': ' waiting for a clinician',
  'record-only': ' added as Record only',
  invited: ' who haven’t opened their invite',
  referred: ' referred by Rehabify',
  clinic: ' from your clinic',
}

interface PatientRow {
  _id: string
  firstName: string
  lastName: string
  email: string
  phoneNumber?: string
  imageUrl?: string
  patientNumber?: string
  clinician: string
  isReferral: boolean
  /** Progress of the Rehabify referral this patient came from, when known */
  referralStatus: string | null
  lastVisit: number | null
  careStatus: CareStatus
  /** In care but still with the owner, who doesn't treat */
  needsClinician: boolean
  /** Added by the clinic, hasn't joined yet: send their WhatsApp link (or a reminder) */
  invitePending: boolean
  /** Not invited · Invited · Joined · Programme started */
  join: PatientJoinState | null
}

/** "Ada Obi", "Ada Obi & Tunde Bello", "Ada Obi + 2 more": the lead first, then the rest of the care team. */
function careTeamLabel(lead: string, others: string[]) {
  if (!lead) return others.join(', ')
  if (others.length === 0) return lead
  return others.length === 1 ? `${lead} & ${others[0]}` : `${lead} + ${others.length} more`
}

function fullName(first?: string, last?: string) {
  return `${first ?? ''} ${last ?? ''}`.trim()
}

function describeLastVisit(days: number | null) {
  if (days === null) return 'No visit yet'
  if (days === 0) return 'Last seen today'
  if (days === 1) return 'Last seen yesterday'
  if (days < 14) return `Last seen ${days} days ago`
  return `Last seen ${Math.floor(days / 7)} weeks ago`
}

function describeCheckInDue(at: number) {
  const days = differenceInCalendarDays(new Date(), new Date(at))
  if (days === 0) return 'Check-in due today'
  if (days === 1) return 'Check-in due yesterday'
  if (days > 1 && days < 14) return `Check-in due ${days} days ago`
  return `Check-in due ${format(new Date(at), 'd MMM')}`
}

// useSearchParams needs a Suspense boundary for the static build
export default function ClinicPatientsPage() {
  return (
    <Suspense
      fallback={
        <PageShell title="Patients">
          <Skeleton className="h-64 rounded-xl" />
        </PageShell>
      }
    >
      <ClinicPatients />
    </Suspense>
  )
}

function ClinicPatients() {
  const { requireFullAccess, canUse } = useClinicAccess()
  const searchParams = useSearchParams()
  const urlFilter = parseFilter(searchParams.get('filter'))
  const urlPatient = searchParams.get('patient')
  const [searchTerm, setSearchTerm] = useState('')
  const [filter, setFilterState] = useState<SourceFilter>(urlFilter)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active')
  const [isAddPatientOpen, setIsAddPatientOpen] = useState(false)
  // Existing patients from a spreadsheet (a clinic moving from Excel or paper)
  const [importOpen, setImportOpen] = useState(false)
  // One tap: opens WhatsApp with the patient's chat and their join link
  const sendLink = useSendJoinLink()
  const router = useRouter()
  // Each patient has their own page: the clinician's workspace, read-only, plus the clinic's tools
  const openRecord = (patientId: string, tab?: string) =>
    router.push(`/dashboard/clinic/patients/${encodeURIComponent(patientId)}${tab ? `?tab=${tab}` : ''}`)

  // Links like ?filter=referred (old Referrals page); older ?patient=<id> links open the record page
  useEffect(() => setFilterState(urlFilter), [urlFilter])
  useEffect(() => {
    if (urlPatient) router.replace(`/dashboard/clinic/patients/${encodeURIComponent(urlPatient)}`)
  }, [urlPatient, router])

  const setFilter = (next: SourceFilter) => {
    setFilterState(next)
    replaceQuery({ filter: next === 'all' ? null : next })
  }

  // Patients needs the Patients page; the referral inbox needs Referrals (a role can have either)
  const seesPatients = canUse('patients')
  const seesReferrals = canUse('referrals')

  const clinicPatients = useQuery(api.clinics.getClinicPatients, seesPatients ? {} : 'skip')
  const followUpQueue = useQuery(api.clinicTools.getClinicFollowUpQueue, seesPatients ? {} : 'skip')
  const referralsRaw = useQuery(api.clinicTools.getClinicRehabifyReferrals, seesReferrals ? {} : 'skip') as
    | ClinicReferral[]
    | undefined

  // Accepted referrals point at the patient record they became
  const referralByPatient = useMemo(() => {
    const map = new Map<string, ClinicReferral>()
    for (const ref of referralsRaw ?? []) {
      if (!ref.patientId) continue
      const current = map.get(String(ref.patientId))
      if (!current || ref.createdAt > current.createdAt) map.set(String(ref.patientId), ref)
    }
    return map
  }, [referralsRaw])

  const waitingReferrals = useMemo(() => (referralsRaw ?? []).filter(isWaitingReferral), [referralsRaw])

  const rows = useMemo<PatientRow[]>(() => {
    if (!clinicPatients) return []
    const now = Date.now()
    return clinicPatients.map((p: any) => {
      const lastSession: number | undefined = p.stats?.lastSessionDate
      const referral = referralByPatient.get(String(p._id))
      return {
        _id: String(p._id),
        firstName: p.firstName ?? '',
        lastName: p.lastName ?? '',
        email: p.email ?? '',
        phoneNumber: p.phoneNumber ?? undefined,
        imageUrl: p.imageUrl ?? undefined,
        patientNumber: p.patientNumber ?? undefined,
        // The lead, and anyone else on their care team
        clinician: careTeamLabel(
          p.primaryPhysiotherapist ? fullName(p.primaryPhysiotherapist.firstName, p.primaryPhysiotherapist.lastName) : '',
          ((p.otherClinicians ?? []) as { firstName: string; lastName: string }[]).map((c) => fullName(c.firstName, c.lastName))
        ),
        isReferral: p.source === 'rehabify_referral' || Boolean(referral),
        referralStatus: referral?.status ?? null,
        // lastSessionDate can be a future booking, so only past visits count as "last visit"
        lastVisit: lastSession && lastSession <= now ? lastSession : null,
        // Patients without a care status are in care
        careStatus: p.careStatus === 'paused' || p.careStatus === 'discharged' ? p.careStatus : 'active',
        needsClinician: Boolean(p.needsClinician),
        invitePending: needsInvite(p.join),
        join: p.join ?? null,
      }
    })
  }, [clinicPatients, referralByPatient])

  // Earlier referrals with no matching row (e.g. the patient record is gone), so none drop out of sight
  const unmatchedReferrals = useMemo(() => {
    const earlier = (referralsRaw ?? []).filter((ref) => !isWaitingReferral(ref))
    if (!seesPatients) return earlier
    if (clinicPatients === undefined) return []
    const ids = new Set(rows.map((r) => r._id))
    return earlier.filter((ref) => !ref.patientId || !ids.has(String(ref.patientId)))
  }, [referralsRaw, rows, clinicPatients, seesPatients])

  const statusRows = useMemo(
    () => (statusFilter === 'all' ? rows : rows.filter((p) => p.careStatus === statusFilter)),
    [rows, statusFilter]
  )

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()
    return statusRows.filter((p) => {
      if (filter === 'referred' && !p.isReferral) return false
      if (filter === 'clinic' && p.isReferral) return false
      if (filter === 'needs-clinician' && !p.needsClinician) return false
      if (filter === 'invited' && !p.invitePending) return false
      if (filter === 'record-only' && !p.join?.recordOnly) return false
      if (!term) return true
      return (
        fullName(p.firstName, p.lastName).toLowerCase().includes(term) ||
        p.email.toLowerCase().includes(term) ||
        (p.phoneNumber ?? '').replace(/\s/g, '').includes(term.replace(/\s/g, '')) ||
        matchesRehabifyId(p.patientNumber, term)
      )
    })
  }, [statusRows, filter, searchTerm])

  const openAddPatient = () => requireFullAccess('Add patient', () => setIsAddPatientOpen(true))
  // "Add patient" from Home or the setup checklist (?add=1) opens the form here
  const openAddRef = useRef(openAddPatient)
  openAddRef.current = openAddPatient
  useEffect(() => listenForShortcut(CLINIC_ADD_PATIENT_EVENT, 'add', () => openAddRef.current()), [])

  const filterCounts: Partial<Record<SourceFilter, number>> = {
    'needs-clinician': rows.filter((p) => p.needsClinician).length,
    invited: rows.filter((p) => p.invitePending && p.careStatus === 'active').length,
    'record-only': rows.filter((p) => p.join?.recordOnly && p.careStatus === 'active').length,
    referred: waitingReferrals.length,
  }

  const addButton = (
    <Button size="sm" onClick={openAddPatient} className={cn(primaryButtonClass, 'h-9')}>
      <UserPlus className="mr-1.5 h-4 w-4" />
      Add patient
    </Button>
  )
  const headerActions = (
    <>
      <Button size="sm" variant="outline" className="h-9" onClick={() => requireFullAccess('Import patients', () => setImportOpen(true))}>
        <Upload className="mr-1.5 h-4 w-4" />
        Import
      </Button>
      {addButton}
    </>
  )

  const dueForCheckIn = (followUpQueue ?? []).slice(0, 5)
  const isSearching = Boolean(searchTerm.trim())

  const statusNoun = STATUS_NOUN[statusFilter]
  const inCareCount = rows.filter((p) => p.careStatus === 'active').length
  const countLabel = `${statusRows.length} ${statusRows.length === 1 ? statusNoun.one : statusNoun.many}`
  const description = !seesPatients
    ? 'Patients Rehabify has referred to your clinic.'
    : clinicPatients === undefined
      ? undefined
      : statusFilter === 'active'
        ? `${countLabel} at your clinic`
        : statusFilter === 'all'
          ? `${countLabel} · ${inCareCount} in care`
          : countLabel

  const referralInbox =
    referralsRaw === undefined ? (
      <Skeleton className="h-28 rounded-xl" />
    ) : (
      <ReferralInbox waiting={waitingReferrals} others={unmatchedReferrals} />
    )

  // A role with Referrals but not Patients: just the referral inbox
  if (!seesPatients) {
    return (
      <PageShell title="Patients" description={description}>
        {referralInbox}
      </PageShell>
    )
  }

  return (
    <PageShell
      title="Patients"
      description={description}
      actions={headerActions}
      info="Patients belong to the clinic. Each has a clinician who treats them; their notes, plans and programmes stay with them if that changes."
    >
      {dueForCheckIn.length > 0 && (
        <Panel
          title="Due for a check-in"
          description="Check-in date reached, or nothing booked and not seen for a week."
          actions={
            followUpQueue && followUpQueue.length > 5 ? (
              <span className="text-xs text-pt-muted">
                Showing 5 of {followUpQueue.length}
              </span>
            ) : undefined
          }
        >
          <ul className="divide-y divide-pt-line">
            {dueForCheckIn.map((item: any) => (
              <li
                key={item.patientId}
                className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-pt-ink">{item.patientName}</p>
                  <p className="text-xs text-pt-muted">
                    {[
                      typeof item.checkInDueAt === 'number' ? describeCheckInDue(item.checkInDueAt) : null,
                      describeLastVisit(item.daysSinceLastVisit),
                      item.phone,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {item.phone && (
                    <Button asChild variant="outline" size="sm" className="h-8 text-xs">
                      <a href={`tel:${item.phone.replace(/\s/g, '')}`}>
                        <Phone className="mr-1 h-3.5 w-3.5" />
                        Call
                      </a>
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => openRecord(String(item.patientId), 'followups')}
                  >
                    Open record
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-pt-faint" />
          <Input
            type="search"
            placeholder="Search by name, phone, email or patient ID"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="h-10 border-pt-line bg-pt-surface pl-9 text-sm"
            aria-label="Search patients"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter patients by source">
            {FILTERS.map((f) => {
              const active = filter === f.value
              const count = filterCounts[f.value] ?? 0
              if (f.onlyWhenUsed && count === 0 && !active) return null
              return (
                <button
                  key={f.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(f.value)}
                  className={cn(
                    'shrink-0 rounded-full border px-3.5 py-1.5 text-sm transition-colors',
                    active
                      ? 'border-pt-primary bg-pt-primary font-medium text-pt-on-primary'
                      : 'border-pt-line bg-pt-surface text-pt-muted hover:border-pt-line-strong'
                  )}
                >
                  {f.label}
                  {count > 0 && f.value !== 'invited' && f.value !== 'record-only' && (
                    <span
                      className="ml-1.5 inline-block min-w-5 rounded-full bg-pt-accent px-1.5 text-center text-[11px] font-bold leading-5 text-[#06210a]"
                      aria-label={`${count} waiting`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as StatusFilter)}>
            <SelectTrigger
              aria-label="Filter patients by care status"
              className="h-9 w-full border-pt-line bg-pt-surface text-sm text-pt-ink sm:ml-auto sm:w-40"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_FILTERS.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Rehabify referrals: the inbox under "Referred by Rehabify", a pointer to it elsewhere */}
      {seesReferrals &&
        (filter === 'referred' ? (
          referralInbox
        ) : waitingReferrals.length > 0 ? (
          <button
            type="button"
            onClick={() => setFilter('referred')}
            className="flex w-full items-center gap-3 rounded-2xl border border-pt-line-strong bg-pt-surface px-4 py-3 text-left text-sm text-pt-ink transition-colors hover:bg-pt-hover"
          >
            <Inbox className="h-4 w-4 shrink-0 text-pt-faint" />
            <span className="min-w-0 flex-1">
              {waitingReferrals.length} new referral{waitingReferrals.length === 1 ? '' : 's'} from Rehabify waiting for
              your response
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-pt-faint" aria-hidden />
          </button>
        ) : null)}

      {filter === 'referred' && seesReferrals && (
        <h2 className="text-sm font-semibold text-pt-ink">Referred patients</h2>
      )}

      {/* Added during onboarding without an invite: invite them all at once */}
      {filter === 'record-only' && (
        <RecordOnlyInvites count={filterCounts['record-only'] ?? 0} allowed={() => requireFullAccess('Send invites')} />
      )}

      <Panel>
        {clinicPatients === undefined ? (
          <div className="divide-y divide-pt-line">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3 px-5 py-3 sm:px-6">
                <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-40 max-w-full" />
                  <Skeleton className="h-3 w-56 max-w-full" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          rows.length === 0 && filter !== 'referred' ? (
            <EmptyState
              icon={<Users className="h-8 w-8" />}
              title="No patients yet"
              description="Add the patients you are treating so you can keep their notes, home programmes and documents in one place."
              action={addButton}
            />
          ) : isSearching ? (
            <EmptyState
              icon={<Search className="h-8 w-8" />}
              title={`No ${statusNoun.many}${SOURCE_SUFFIX[filter]} match`}
              description="Try a different name, phone number or email."
              action={
                <Button variant="outline" size="sm" onClick={() => setSearchTerm('')}>
                  Clear search
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={<Users className="h-8 w-8" />}
              title={`No ${statusNoun.many}${SOURCE_SUFFIX[filter]}`}
              action={
                filter !== 'all' ? (
                  <Button variant="outline" size="sm" onClick={() => setFilter('all')}>
                    Show all sources
                  </Button>
                ) : statusFilter === 'active' ? (
                  addButton
                ) : undefined
              }
            />
          )
        ) : (
          <ul className="divide-y divide-pt-line">
            {filtered.map((p) => {
              const name = fullName(p.firstName, p.lastName) || p.email || 'Patient'
              const initials = `${p.firstName[0] ?? ''}${p.lastName[0] ?? ''}`.toUpperCase() || 'P'
              const meta = [
                p.phoneNumber,
                p.needsClinician ? 'No clinician yet' : p.clinician || 'No clinician',
                p.lastVisit ? `Last visit ${format(new Date(p.lastVisit), 'd MMM yyyy')}` : 'No visit yet',
              ]
                .filter(Boolean)
                .join(' · ')
              return (
                <li key={p._id} className="flex items-center">
                  <button
                    type="button"
                    onClick={() => openRecord(p._id)}
                    className="flex w-full min-w-0 flex-1 items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-pt-hover focus-visible:bg-pt-sunken focus-visible:outline-none sm:px-6"
                  >
                    <Avatar className="h-9 w-9 shrink-0 border border-pt-line">
                      <AvatarImage src={p.imageUrl} alt="" />
                      <AvatarFallback className="bg-pt-sunken text-xs font-medium text-pt-ink">
                        {initials}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="min-w-0 truncate text-sm font-medium text-pt-ink">
                          {name}
                        </span>
                        <RehabifyId value={p.patientNumber} copyable={false} />
                        {p.needsClinician && <StatusBadge tone="ink">Needs a clinician</StatusBadge>}
                        {p.careStatus === 'active' && <JoinStatusChip join={p.join} />}
                        {p.careStatus === 'paused' && <StatusBadge>Paused</StatusBadge>}
                        {p.careStatus === 'discharged' && <StatusBadge>Discharged</StatusBadge>}
                        {p.isReferral && <StatusBadge tone="teal">Referred by Rehabify</StatusBadge>}
                        {p.referralStatus && <ReferralProgressBadge status={p.referralStatus} />}
                      </div>
                      <p className="truncate text-xs text-pt-muted">{meta}</p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-pt-faint" aria-hidden />
                  </button>
                  {p.invitePending && p.careStatus === 'active' && (
                    <button
                      type="button"
                      disabled={sendLink.busy}
                      onClick={() => void sendLink.send(p._id, p.firstName)}
                      aria-label={`Send ${name} their link on WhatsApp`}
                      title={p.join?.status === 'invited' ? 'Send a reminder on WhatsApp' : p.join?.recordOnly ? 'Send their invite (Record only so far)' : 'Send their link on WhatsApp'}
                      className="mr-3 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-pt-accent px-3 text-xs font-semibold text-[#06210a] transition hover:opacity-90 active:scale-[0.97] disabled:opacity-60 sm:mr-5"
                    >
                      <WhatsApp className="h-4 w-4" />
                      <span className="hidden sm:inline">{p.join?.status === 'invited' ? 'Remind' : p.join?.recordOnly ? 'Send invite' : 'Send link'}</span>
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Panel>

      <AddPatientModal isOpen={isAddPatientOpen} onClose={() => setIsAddPatientOpen(false)} />
      <ImportPatientsDrawer open={importOpen} onClose={() => setImportOpen(false)} />
    </PageShell>
  )
}
