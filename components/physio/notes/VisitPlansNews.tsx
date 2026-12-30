'use client'

/**
 * One-time "What's new" for notes from the calendar and package balances (owner, 30 Dec 2026):
 * clinicians get it in the physio portal, clinic owners and staff on the clinic dashboard. Shown
 * once per person, to accounts from before the release, until the end of January 2027. Each person
 * only reads about what their role can do.
 */

import { CalendarDays, CheckCircle2, NotebookPen, Package } from '@/components/icons'
import { WhatsNewPopup, type WhatsNewItem } from '@/components/shared/WhatsNewPopup'

// Released 30 Dec 2026 (about 06:00 Lagos); old news after January
const RELEASED_AT = Date.UTC(2026, 11, 30, 5, 0)
const SHOW_UNTIL = Date.UTC(2027, 1, 1)

const PHYSIO = '/dashboard/physiotherapist'
const CLINIC = '/dashboard/clinic'

const START_PART_USED = 'If they’ve already used some sessions, choose Yes and enter how many.'

/** Every clinician with full access (physio shell). `canAddPackages`: their own practice, or a clinic role with Billing. */
export function PhysioVisitPlansNews({ enabled, canAddPackages }: { enabled: boolean; canAddPackages: boolean }) {
  const items: WhatsNewItem[] = [
    {
      icon: NotebookPen,
      title: 'Plan a visit before it starts',
      body: 'Open an appointment from your schedule, read the earlier notes and write your plan. Only you see it.',
      href: `${PHYSIO}/appointments`,
      cta: 'Open my schedule',
    },
    {
      icon: CheckCircle2,
      title: 'Finish the same note afterwards',
      body: 'Open the appointment again and your plan is waiting. Change it to what happened, then finalise it.',
    },
    canAddPackages
      ? {
          icon: Package,
          title: 'Track session packages',
          body: `Open the patient, go to Payments and choose Add a package. ${START_PART_USED}`,
          href: `${PHYSIO}/patients`,
          cta: 'Open my patients',
        }
      : {
          icon: Package,
          title: 'See the sessions left',
          body: 'When your clinic records a patient’s package, their record shows the sessions completed and remaining.',
        },
  ]
  return (
    <WhatsNewPopup
      storageKey="physio:whats-new-2026-12-30"
      title="Your notes, straight from the calendar"
      items={items}
      enabled={enabled}
      joinedBefore={RELEASED_AT}
      showUntil={SHOW_UNTIL}
    />
  )
}

/** Clinic owners and staff who use the calendar (clinic layout). */
export function ClinicVisitPlansNews({ enabled, seesNotes, canAddPackages }: { enabled: boolean; seesNotes: boolean; canAddPackages: boolean }) {
  const items: WhatsNewItem[] = [
    {
      icon: CalendarDays,
      title: 'Open any appointment',
      body: seesNotes
        ? 'Click it to see its notes, the patient’s earlier notes and their package balance in one place.'
        : 'Click it to see the patient’s package balance and the visit’s details in one place.',
      href: `${CLINIC}/appointments`,
      cta: 'Open Appointments',
    },
    ...(seesNotes
      ? [
          {
            icon: NotebookPen,
            title: 'Clinicians can plan ahead',
            body: 'They open an appointment from their schedule before it starts, read earlier notes and write a plan, then finish the same note afterwards.',
          },
        ]
      : []),
    ...(canAddPackages
      ? [
          {
            icon: Package,
            title: 'Record a patient’s package',
            body: seesNotes
              ? `Open the patient and choose Add a package. ${START_PART_USED}`
              : `Open Packages & vouchers and choose Add a patient’s package. ${START_PART_USED}`,
            ...(seesNotes ? { href: `${CLINIC}/patients`, cta: 'Open Patients' } : {}),
          },
        ]
      : []),
  ]
  return (
    <WhatsNewPopup
      storageKey="clinic:whats-new-2026-12-30"
      title="Notes and packages on your calendar"
      items={items}
      enabled={enabled}
      joinedBefore={RELEASED_AT}
      showUntil={SHOW_UNTIL}
    />
  )
}
