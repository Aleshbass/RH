/** When clinic physios could first open a private practice: drives its "New" tag (lib/newFeature.ts). */
export const PRIVATE_PRACTICE_LIVE_AT = '2026-12-31T14:40:00Z'

export type SpaceName = 'clinic' | 'own'

/** physioSpaces.getMySpaces (convex/physioSpaces.ts); null for anyone who isn't a clinic's physio. */
export type MySpaces = {
  open: SpaceName
  /** Works both ways: the switcher shows */
  both: boolean
  status: 'clinic_only' | 'review' | 'on' | 'off' | null
  needsAnswer: boolean
  clinicName: string
  clinicLogoUrl: string | null
  otherUnread: number
  needsLicenceCheck: boolean
  licenceSent: boolean
  declinedNote: string | null
}
