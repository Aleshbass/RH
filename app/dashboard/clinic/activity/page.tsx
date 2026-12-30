'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { History } from '@/components/icons'
import { EmptyState, PageShell, Panel } from '@/components/clinic/ui'
import { rowClass } from '@/components/clinic/formKit'

type Row = {
  _id: string
  at: number
  action: string
  actor: string
  patientId: Id<'users'> | null
  patientName: string | null
  details: Record<string, string | number | boolean>
}

const activityRef = makeFunctionReference<
  'query',
  { before?: number; patientId?: Id<'users'> },
  { rows: Row[]; oldest: number | null; more: boolean } | null
>('clinicExport:listActivity')

/** What each logged action means, in words. */
const LABELS: Record<string, string> = {
  clinic_record_viewed: 'opened the record of',
  clinic_patient_arrived: 'checked in',
  clinic_patients_imported: 'imported patients',
  clinic_forms_sent: 'sent forms to',
  clinic_form_created: 'created a form',
  clinic_letter_written: 'wrote a letter for',
  clinic_hmo_added: 'added an HMO',
  clinic_hmo_cover_added: 'added HMO cover for',
  clinic_hmo_cover_changed: 'changed HMO cover for',
  clinic_hmo_pa_added: 'added a PA code for',
  clinic_hmo_pa_removed: 'removed a PA code for',
  clinic_hmo_visit_billed: 'billed a visit to an HMO for',
  clinic_hmo_visit_unbilled: 'took a visit off the HMO bill for',
  clinic_hmo_claim_created: 'created an HMO claim',
  clinic_hmo_claim_submitted: 'marked an HMO claim as sent',
  clinic_hmo_claim_queried: 'marked an HMO claim as queried',
  clinic_hmo_claim_rejected: 'marked an HMO claim as rejected',
  clinic_hmo_claim_draft: 'took an HMO claim back to not sent',
  clinic_hmo_claim_paid: 'recorded an HMO payment',
  clinic_hmo_claim_payment_cleared: 'cleared an HMO payment',
  clinic_hmo_claim_deleted: 'deleted an HMO claim',
  clinic_package_created: 'added a package',
  clinic_package_sold: 'sold a package to',
  clinic_package_session_used: 'counted a package session for',
  clinic_package_session_returned: 'gave back a package session for',
  clinic_package_cancelled: 'stopped a package for',
  clinic_voucher_created: 'added a voucher',
  clinic_package_use_corrected: 'corrected the package sessions of',
  referral_route_added: 'added a referral route',
  referral_route_updated: 'changed a referral route',
  patient_referral_route_set: 'changed the referral route of',
  referral_rebate_paid: 'recorded a rebate paid to',
  referral_rebate_payment_removed: 'removed a recorded rebate payment',
  clinic_pay_rule_set: "set a clinician's pay",
  clinic_staff_paid: 'marked a clinician paid',
  clinic_visit_policy_saved: 'changed the missed-visit rules',
  clinic_public_page_saved: 'saved the public page',
  clinic_public_page_off: 'turned the public page off',
  clinic_web_request_booked: 'booked a website request for',
  staff_role_updated: "changed a team member's role",
  staff_status_updated: "changed a team member's access",
  rehabify_sharing_changed: 'changed what Rehabify can see about patients',
  patient_shared_with_rehabify: 'shared with Rehabify the details of',
  patient_sharing_stopped: 'stopped sharing with Rehabify the details of',
}

const describe = (row: Row) => LABELS[row.action] ?? row.action.replace(/^clinic_/, '').replace(/_/g, ' ')
const extra = (details: Row['details']) =>
  Object.entries(details)
    .filter(([key]) => ['name', 'title', 'hmo', 'code', 'claimNumber', 'month', 'added', 'forms'].includes(key))
    .map(([, value]) => String(value))
    .join(' · ')

/**
 * Clinic › Activity: who did what, and who opened which patient's record. For the owner and team
 * members with full access.
 */
export default function ClinicActivityPage() {
  const [before, setBefore] = useState<number | undefined>(undefined)
  const [pages, setPages] = useState<Row[][]>([])
  const data = useQuery(activityRef, before ? { before } : {})

  if (data === undefined && pages.length === 0) {
    return (
      <PageShell title="Activity">
        <Skeleton className="h-96 rounded-xl" />
      </PageShell>
    )
  }
  if (data === null) {
    return (
      <PageShell title="Activity">
        <Panel>
          <EmptyState icon={<History className="h-8 w-8" />} title="Only the owner can see this" description="The activity log is for the clinic owner and team members with full access." />
        </Panel>
      </PageShell>
    )
  }

  const rows = [...pages.flat(), ...(data?.rows ?? [])]
  return (
    <PageShell
      title="Activity"
      description="Who did what in your clinic, and who opened which patient's record."
      info="Kept for your records and for data protection (NDPA): you can show who accessed a patient's information and when. Opening a record is noted once an hour per person."
    >
      <Panel>
        {rows.length === 0 ? (
          <EmptyState icon={<History className="h-8 w-8" />} title="Nothing yet" description="Changes and record views show here as your team works." />
        ) : (
          <ul className="divide-y divide-pt-line">
            {rows.map((row) => (
              <li key={row._id} className={rowClass}>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-pt-ink">
                    <span className="font-medium">{row.actor || 'Someone'}</span> {describe(row)}{' '}
                    {row.patientId && (
                      <Link href={`/dashboard/clinic/patients/${row.patientId}`} className="font-medium hover:underline">
                        {row.patientName || 'a patient'}
                      </Link>
                    )}
                  </p>
                  {extra(row.details) && <p className="truncate text-xs text-pt-muted">{extra(row.details)}</p>}
                </div>
                <p className="shrink-0 text-xs tabular-nums text-pt-muted">{format(row.at, 'd MMM, HH:mm')}</p>
              </li>
            ))}
          </ul>
        )}
        {data?.more && data.oldest && (
          <div className="px-5 py-4 sm:px-6">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setPages((p) => [...p, data.rows])
                setBefore(data.oldest ?? undefined)
              }}
            >
              Older
            </Button>
          </div>
        )}
      </Panel>
    </PageShell>
  )
}
