'use client'

/**
 * One-time "What's new" for "Add record only" (owner, 16 Dec 2026): the full story for clinic
 * owners and staff on the clinic dashboard, and a short note for every physio (the status labels,
 * and messages opening once a patient joins). Shown once per person, to accounts from before the
 * release, until the end of January 2027.
 */

import { FileText, MessageSquare, Send, Users } from '@/components/icons'
import { CLINIC_ADD_PATIENT_EVENT } from '@/components/clinic/clinicEvents'
import { WhatsNewPopup, type WhatsNewItem } from '@/components/shared/WhatsNewPopup'

// Released 16 Dec 2026 (about 04:00 Lagos); old news after January
const RELEASED_AT = Date.UTC(2026, 11, 16, 3, 0)
const SHOW_UNTIL = Date.UTC(2027, 1, 1)

const CLINIC_PATIENTS = '/dashboard/clinic/patients'

const CLINIC_ITEMS: WhatsNewItem[] = [
  {
    icon: FileText,
    title: 'Add record only',
    body: 'Adding existing patients? In Add patient, choose Add record only. Their record is ready at once for notes, assessments and care plans, and nothing is sent to them. The phone number is optional. Invite patient works as before.',
    href: `${CLINIC_PATIENTS}?add=1`,
    cta: 'Add a patient',
    // Already on Patients: open the form here
    onSelect: (event) => {
      if (window.location.pathname !== CLINIC_PATIENTS) return
      event.preventDefault()
      window.dispatchEvent(new Event(CLINIC_ADD_PATIENT_EVENT))
    },
  },
  {
    icon: Users,
    title: 'Record only, Invited, Joined',
    body: 'Every patient now shows where they are, so you can see who still needs to accept. Joy, their home programme and messages switch on once they accept.',
    href: CLINIC_PATIENTS,
    cta: 'Open Patients',
  },
  {
    icon: Send,
    title: 'Invite them when you’re ready',
    body: 'Press Send invite on a patient’s record, or invite everyone at once from Patients › Record only › Send invites to all.',
    href: `${CLINIC_PATIENTS}?filter=record-only`,
    cta: 'See Record only patients',
  },
]

const PHYSIO_PATIENTS = '/dashboard/physiotherapist/patients'

const PHYSIO_ITEMS: WhatsNewItem[] = [
  {
    icon: Users,
    title: 'Record only, Invited, Joined',
    body: 'Each patient shows where they are. Record only means nothing has been sent to them yet (clinics can now add patients this way), so press Send invite when you’re ready.',
    href: PHYSIO_PATIENTS,
    cta: 'Open my patients',
  },
  {
    icon: MessageSquare,
    title: 'Messages open once they join',
    body: 'You can message a patient once they’ve accepted their invite. Until then the Message button is greyed out. Notes, assessments and programmes work as usual.',
  },
]

/** Clinic owners and staff who look after patients (clinic layout). */
export function ClinicRecordOnlyNews({ enabled }: { enabled: boolean }) {
  return (
    <WhatsNewPopup
      storageKey="clinic:whats-new-2026-12-16"
      title="Add patients now, invite them later"
      items={CLINIC_ITEMS}
      enabled={enabled}
      joinedBefore={RELEASED_AT}
      showUntil={SHOW_UNTIL}
    />
  )
}

/** Every physio with full access (physio shell). */
export function PhysioRecordOnlyNews({ enabled }: { enabled: boolean }) {
  return (
    <WhatsNewPopup
      storageKey="physio:whats-new-2026-12-16"
      title="Patients who haven’t joined yet"
      items={PHYSIO_ITEMS}
      enabled={enabled}
      joinedBefore={RELEASED_AT}
      showUntil={SHOW_UNTIL}
    />
  )
}
