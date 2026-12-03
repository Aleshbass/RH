/**
 * Clinical notes (sessionLogs) their author deleted (physioCare.deleteClinicalNote) are kept for
 * the clinical record but never shown, counted or used: every read of sessionLogs skips them.
 * No imports, so any module can use it without import cycles.
 */
export function isLiveNote(note: { deletedAt?: number }): boolean {
  return note.deletedAt === undefined;
}
