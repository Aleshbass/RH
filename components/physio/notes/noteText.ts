/**
 * How a clinical note's written sections read wherever a note is shown (the Notes tab, a visit's
 * drawer): template headings left blank are dropped, and each section keeps the same name.
 */

/** The parts of a note these read; every note query returns them. */
export type NoteTextFields = {
  noteType?: string
  subjectiveAssessment?: string | null
  objectiveAssessment?: string | null
  diagnosis?: string | null
  goals?: string | null
  treatmentAdministered?: string | null
  planForNextSession?: string | null
}

/** Drops template headings nobody filled in ("Pain score:" with nothing after it). */
export function filledText(text: string | undefined | null): string {
  if (!text) return ''
  return text
    .split(/\r?\n/)
    .filter((line) => !/^\s*[^:\n]{1,48}:\s*$/.test(line))
    .join('\n')
    .trim()
}

/** The filled-in sections in reading order, with their labels. */
export function noteSections(note: NoteTextFields): { label: string; text: string }[] {
  const discharge = note.noteType === 'discharge_summary'
  return (
    [
      ['Subjective', note.subjectiveAssessment],
      ['Objective', note.objectiveAssessment],
      ['Assessment', note.diagnosis],
      ['Goals', note.goals],
      [discharge ? 'Summary' : 'Treatment', note.treatmentAdministered],
      [discharge ? 'Home advice' : 'Plan', note.planForNextSession],
    ] as const
  )
    .map(([label, text]) => ({ label, text: filledText(text) }))
    .filter((section) => section.text)
}
