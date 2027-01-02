/**
 * What comes after something is finished: notes lead to a patient, and one patient to the next.
 * Rules only, so they can be tested. Nothing here names the patient's problem: that's theirs to find.
 */
import type { AnatomyArea } from './anatomy'
import { BODY_CASES, caseById, caseKey, isFreeCase, type BodyCase } from './bodyCases'

/** Words in someone's notes that point to a patient. The joint on its own counts for less. */
const WORDS: [id: string, sure: RegExp, near?: RegExp][] = [
  ['ankle-sprain', /\b(ankle sprains?|sprained ankle|atfl|talofibular|ottawa ankle)\b/gi, /\bankles?\b/gi],
  ['acl-tear', /\b(acl|anterior cruciate|lachman|pivot shift)\b/gi, /\bknees?\b/gi],
  ['achilles-tendinopathy', /\b(achilles|calcaneal tendon)\b/gi],
  ['calf-dvt', /\b(dvt|deep vein|venous thrombo\w*)\b/gi],
  ['sciatica-l5', /\b(sciatica|lumbar radiculopathy|straight leg raise|disc herniation|prolapsed disc)\b/gi],
  ['cauda-equina', /\b(cauda equina|saddle (numbness|anaesthesia|anesthesia))\b/gi],
  ['low-back-pain', /\b(low(er)? back pain|lumbago)\b/gi, /\b(lumbar|spine|spinal)\b/gi],
  ['cuff-pain', /\b(rotator cuff|supraspinatus|impingement|subacromial)\b/gi, /\bshoulders?\b/gi],
  ['frozen-shoulder', /\b(frozen shoulder|adhesive capsulitis)\b/gi],
  ['shoulder-dislocation', /\b(shoulder dislocation|dislocated shoulder|bankart|hill-?sachs|glenohumeral instability)\b/gi],
  ['tennis-elbow', /\b(tennis elbow|lateral epicondyl\w*)\b/gi, /\belbows?\b/gi],
  ['carpal-tunnel', /\b(carpal tunnel|phalen\w*)\b/gi, /\bmedian nerve\b/gi],
  ['scaphoid-fracture', /\b(scaphoid|snuffbox)\b/gi, /\bwrists?\b/gi],
  ['neck-radiculopathy', /\b(cervical radiculopathy|spurling\w*)\b/gi, /\b(neck|cervical)\b/gi],
  ['cervicogenic-headache', /\b(cervicogenic|headaches?)\b/gi],
  ['cervical-myelopathy', /\b(myelopathy|hoffmann\w*)\b/gi],
]
const count = (text: string, words?: RegExp) => (words ? (text.match(words)?.length ?? 0) : 0)

/** The patient these notes are about, or null when it isn't clear. */
export function patientForNotes(title: string, text: string): string | null {
  let best: { id: string; score: number } | null = null
  for (const [id, sure, near] of WORDS) {
    const score = count(title, sure) * 20 + count(text, sure) * 4 + count(title, near) * 5 + count(text, near)
    if (score >= 5 && (!best || score > best.score)) best = { id, score }
  }
  return best?.id ?? null
}

export type PatientAccess = { team: boolean; cases: readonly AnatomyArea[]; everyPatient: boolean; known: Readonly<Record<string, string>> }

/** The next patient this person can open and hasn't worked out: the one asked for, then the same area, then any. */
export function nextPatient(access: PatientAccess, wanted: string | null, except?: string): BodyCase | null {
  const open = BODY_CASES.filter(
    (c) => c.id !== except && (access.team || access.cases.includes(c.area)) && (access.everyPatient || isFreeCase(c.id)) && (access.known[caseKey(c.id)] ?? 'learning') === 'learning'
  )
  const area = caseById(wanted ?? except)?.area
  return open.find((c) => c.id === wanted) ?? open.find((c) => c.area === area) ?? open[0] ?? null
}
