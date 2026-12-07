import type { DesignDocument, Layer } from '../schemas/design-document.js';

/** Zip folders for the uploaded originals (docs/08 #19): the ones the approved design uses, and the rest. */
export const ORIGINALS_USED_FOLDER = 'originals/used-in-design';
export const ORIGINALS_OTHER_FOLDER = 'originals/other-project-photos';

type SourcePhoto = { id: string; fileId: string; cutoutFileId: string | null };

function imageLayers(layers: readonly Layer[]): Array<Extract<Layer, { kind: 'image' }>> {
  return layers.flatMap((l) => (l.kind === 'image' ? [l] : l.kind === 'group' ? imageLayers(l.children) : []));
}

/**
 * Splits a project's uploaded originals into the ones a design uses and the others. A photo is
 * used when an image layer comes from it (its provenance names it, or the layer shows the
 * photo itself or its cut-out), hidden layers included: they are in design.psd too.
 * Order is kept within each group.
 */
export function splitOriginals<T extends SourcePhoto>(document: DesignDocument, sourceImages: readonly T[]): { used: T[]; other: T[] } {
  const layers = imageLayers(document.layers);
  const sourceIds = new Set(layers.flatMap((l) => (l.provenance.sourceImageId ? [l.provenance.sourceImageId] : [])));
  const fileIds = new Set(layers.map((l) => l.fileId));
  const isUsed = (s: T) => sourceIds.has(s.id) || fileIds.has(s.fileId) || (s.cutoutFileId !== null && fileIds.has(s.cutoutFileId));
  return { used: sourceImages.filter(isUsed), other: sourceImages.filter((s) => !isUsed(s)) };
}
