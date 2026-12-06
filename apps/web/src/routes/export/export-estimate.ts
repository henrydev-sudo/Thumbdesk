import type { DesignDocument, DesignEvent, ExportFileId } from '@thumbdesk/shared';

/**
 * How many files each choice puts in the zip, and rough sizes for the records the server writes
 * at export (docs/08 #17), so the button counts what the zip holds instead of the choices.
 */

/** manifest.json is always in the zip. */
export const MANIFEST_FILES = 1;

export function filesPerChoice(id: ExportFileId, counts: { youtubeImages: number; originals: number }): number {
  if (id === 'youtube') return counts.youtubeImages;
  if (id === 'originals') return counts.originals;
  // The edit history is a PDF and the machine-readable JSON with the hash chain.
  if (id === 'history') return 2;
  return 1;
}

/** Bytes of one history row in edit-history.json besides its patch and document, measured on real exports. */
const EVENT_ROW_BYTES = 1200;

/**
 * edit-history.json and .pdf together. The JSON repeats the whole design after every change
 * that made a new version, so that part grows with the size of the design.
 */
export function historyEstimate(events: readonly DesignEvent[], document: DesignDocument): number {
  const documentBytes = JSON.stringify(document).length;
  const json = events.reduce((sum, e) => sum + EVENT_ROW_BYTES + (e.patch ? JSON.stringify(e.patch).length : 0) + (e.documentVersion !== null ? documentBytes : 0), 0);
  const pdf = 22_000 + 60 * events.length;
  return json + pdf;
}

export const OWNERSHIP_ESTIMATE = 21_000;

export function referenceEstimate(referenceCount: number): number {
  return 14_000 + 400 * referenceCount;
}
