import { applyPatch, type DesignDocument, type DocumentPatch } from '../schemas/design-document.js';

/**
 * The patch that moves `ids` (kept in their current top-to-bottom order) so they sit
 * together at `slot`, a gap in the current list: 0 is above the top layer and
 * `layers.length` is below the bottom one. Null when nothing would change.
 */
export function moveToSlotPatch(doc: DesignDocument, ids: string[], slot: number): DocumentPatch | null {
  const moving = doc.layers.filter((l) => ids.includes(l.id));
  if (moving.length === 0) return null;
  const above = doc.layers.slice(0, slot).filter((l) => !ids.includes(l.id));
  const below = doc.layers.slice(slot).filter((l) => !ids.includes(l.id));
  const wanted = [...above, ...moving, ...below].map((l) => l.id);
  return orderPatch(doc, wanted);
}

/** Up (toward the top) or down by one place, as a block; front and back go all the way. */
export function stepPatch(doc: DesignDocument, ids: string[], move: 'front' | 'forward' | 'backward' | 'back'): DocumentPatch | null {
  const indexes = doc.layers.flatMap((l, i) => (ids.includes(l.id) ? [i] : []));
  const first = indexes[0];
  const last = indexes[indexes.length - 1];
  if (first === undefined || last === undefined) return null;
  if (move === 'front') return moveToSlotPatch(doc, ids, 0);
  if (move === 'back') return moveToSlotPatch(doc, ids, doc.layers.length);
  // One place past the nearest layer that is not moving.
  if (move === 'forward') return first === 0 ? null : moveToSlotPatch(doc, ids, first - 1);
  return last === doc.layers.length - 1 ? null : moveToSlotPatch(doc, ids, last + 2);
}

/** reorderLayer ops that turn the current order into `wanted` (every id, top first). */
function orderPatch(doc: DesignDocument, wanted: string[]): DocumentPatch | null {
  const patch: DocumentPatch = [];
  let working = doc;
  wanted.forEach((id, toIndex) => {
    if (working.layers[toIndex]?.id === id) return;
    const op = { op: 'reorderLayer' as const, layerId: id, toIndex };
    patch.push(op);
    working = applyPatch(working, [op]);
  });
  return patch.length > 0 ? patch : null;
}
