import { applyPatch, MAX_LAYER_GROUPS, type DesignDocument, type DocumentPatch, type Layer, type LayerGroup, type PatchOp } from '../schemas/design-document.js';
import { uuidv7 } from './ids.js';
import { moveToSlotPatch } from './layer-order.js';

/**
 * Groups the user makes in the Layers panel (docs/11). A group is a name plus the layers that
 * point at it with `groupId`; its layers are kept next to each other, so the panel shows one
 * header above them. Groups do not nest.
 */

/** The layers of a group, top first. */
export function groupMembers(doc: DesignDocument, groupId: string): Layer[] {
  return doc.layers.filter((l) => l.groupId === groupId);
}

/** The ids to select for a click on `layer` on the canvas: its whole group, or the layer alone. */
export function selectionFor(doc: DesignDocument, layer: Layer): string[] {
  return layer.groupId ? groupMembers(doc, layer.groupId).map((l) => l.id) : [layer.id];
}

/** removeGroup ops for every group that has layers in `before` and none in `after`. */
function emptiedGroups(before: DesignDocument, after: DesignDocument): PatchOp[] {
  const used = new Set(after.layers.flatMap((l) => (l.groupId ? [l.groupId] : [])));
  const had = new Set(before.layers.flatMap((l) => (l.groupId ? [l.groupId] : [])));
  return (after.groups ?? []).filter((g) => had.has(g.id) && !used.has(g.id)).map((g) => ({ op: 'removeGroup' as const, groupId: g.id }));
}

/** `patch` plus the removal of the groups it leaves empty, so no empty group stays behind. */
export function withEmptyGroupsRemoved(doc: DesignDocument, patch: DocumentPatch): DocumentPatch {
  if (!doc.groups?.length) return patch;
  try {
    return [...patch, ...emptiedGroups(doc, applyPatch(doc, patch))];
  } catch {
    return patch;
  }
}

/** "Group 1", "Group 2"… the first number no group uses yet. */
export function nextGroupName(doc: DesignDocument): string {
  const taken = new Set((doc.groups ?? []).map((g) => g.name));
  for (let n = 1; ; n += 1) if (!taken.has(`Group ${n}`)) return `Group ${n}`;
}

/**
 * Puts `ids` into a new group, gathered where the top one of them is now. Layers that were in
 * another group leave it. Null when fewer than two layers are given or no group can be added.
 */
export function groupPatch(doc: DesignDocument, ids: string[], group: LayerGroup = { id: uuidv7(), name: nextGroupName(doc) }): DocumentPatch | null {
  const members = doc.layers.filter((l) => ids.includes(l.id));
  if (members.length < 2 || (doc.groups?.length ?? 0) >= MAX_LAYER_GROUPS) return null;
  const top = doc.layers.findIndex((l) => ids.includes(l.id));
  const patch: DocumentPatch = [
    { op: 'addGroup', group },
    ...members.map((l): PatchOp => ({ op: 'updateLayer', layerId: l.id, changes: { groupId: group.id } })),
    ...(moveToSlotPatch(doc, ids, top) ?? []),
  ];
  return withEmptyGroupsRemoved(doc, patch);
}

/** Takes every layer out of the group and removes it. The layers stay where they are. */
export function ungroupPatch(doc: DesignDocument, groupId: string): DocumentPatch {
  return [...groupMembers(doc, groupId).map((l): PatchOp => ({ op: 'updateLayer', layerId: l.id, changes: { groupId: null } })), { op: 'removeGroup', groupId }];
}

/**
 * Takes `ids` out of their groups. A layer in the middle of its group moves to just below
 * it, so the group's layers stay together.
 */
export function leaveGroupPatch(doc: DesignDocument, ids: string[]): DocumentPatch | null {
  const leaving = doc.layers.filter((l) => ids.includes(l.id) && l.groupId);
  if (leaving.length === 0) return null;
  let patch: DocumentPatch = leaving.map((l): PatchOp => ({ op: 'updateLayer', layerId: l.id, changes: { groupId: null } }));
  let working = applyPatch(doc, patch);
  for (const groupId of new Set(leaving.map((l) => l.groupId as string))) {
    const rest = working.layers.flatMap((l, i) => (l.groupId === groupId ? [i] : []));
    const last = rest[rest.length - 1];
    const stuck = leaving.filter((l) => l.groupId === groupId && last !== undefined && working.layers.findIndex((x) => x.id === l.id) < last).map((l) => l.id);
    const move = last !== undefined && stuck.length > 0 ? moveToSlotPatch(working, stuck, last + 1) : null;
    if (move) {
      patch = [...patch, ...move];
      working = applyPatch(working, move);
    }
  }
  return withEmptyGroupsRemoved(doc, patch);
}

/** True when `ids` are exactly every layer of one group. */
export function wholeGroupOf(doc: DesignDocument, ids: string[]): string | null {
  const first = doc.layers.find((l) => ids.includes(l.id));
  const g = first?.groupId;
  if (!g) return null;
  const members = groupMembers(doc, g).map((l) => l.id);
  return members.length === ids.length && members.every((id) => ids.includes(id)) ? g : null;
}

/**
 * Dragging rows to `slot` (a gap in the list, 0 above the top row). A whole group moves as
 * one and never lands inside another group. Other layers join the group they are dropped
 * into, stay in their own group when dropped at its edge, and otherwise leave it.
 */
export function dropPatch(doc: DesignDocument, ids: string[], slot: number): DocumentPatch | null {
  const whole = wholeGroupOf(doc, ids);
  let at = slot;
  if (whole) {
    const others = doc.layers;
    const h = others[at - 1]?.groupId;
    if (h && h !== whole && others[at]?.groupId === h) while (at > 0 && others[at - 1]?.groupId === h) at -= 1;
  }
  const order = moveToSlotPatch(doc, ids, at) ?? [];
  if (whole) return order.length > 0 ? order : null;
  const after = order.length > 0 ? applyPatch(doc, order) : doc;
  const first = after.layers.findIndex((l) => ids.includes(l.id));
  const last = first + ids.length - 1;
  const above = after.layers[first - 1]?.groupId;
  const below = after.layers[last + 1]?.groupId;
  const changes = after.layers.slice(first, last + 1).flatMap((l): PatchOp[] => {
    const next = above && above === below ? above : l.groupId && (l.groupId === above || l.groupId === below) ? l.groupId : undefined;
    return next === l.groupId ? [] : [{ op: 'updateLayer', layerId: l.id, changes: { groupId: next ?? null } }];
  });
  const patch = [...order, ...changes];
  return patch.length > 0 ? withEmptyGroupsRemoved(doc, patch) : null;
}
