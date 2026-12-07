import { TOOLS, type ToolId } from './tools';

/**
 * Every shortcut of the Design screen, in one table (docs/12 #12). The key handler of the
 * Design screen finds what a key press does here (matchShortcut), and the "Keyboard
 * shortcuts" dialog lists this same table, so the list is always the keys that work.
 */

/** A key and its modifiers. `mod` is Ctrl, or Cmd on a Mac. `shift` left out: either. */
export type KeyCombo = { key: string; mod?: boolean; shift?: boolean; alt?: boolean };

/** Shortcuts the Design screen's keydown handler acts on. */
export type KeyActionId =
  | `tool:${ToolId}`
  | 'pen-close'
  | 'pen-remove-point'
  | 'pen-clear'
  | 'delete'
  | 'escape'
  | 'nudge'
  | 'nudge-10'
  | 'forward'
  | 'backward'
  | 'front'
  | 'back'
  | 'duplicate'
  | 'copy-style'
  | 'paste-style'
  | 'clip'
  | 'ungroup'
  | 'group'
  | 'select-all'
  | 'undo'
  | 'redo'
  | 'help';

/** Shortcuts that come through the browser's copy and paste events, or with the mouse. */
export type OtherActionId = 'copy-layers' | 'paste' | 'drop-files' | 'shift-click' | 'direct-click' | 'alt-zoom' | 'constrain' | 'no-snap' | 'clone-source';

export type ShortcutId = KeyActionId | OtherActionId;

export const SHORTCUT_GROUPS = ['Tools', 'Layers', 'Edit', 'Pen', 'Canvas', 'Help'] as const;
export type ShortcutGroup = (typeof SHORTCUT_GROUPS)[number];

export type Shortcut = {
  id: ShortcutId;
  group: ShortcutGroup;
  label: string;
  /** How the keys are shown, e.g. "Ctrl+Shift+Z". "Mod" becomes Ctrl, or ⌘ on a Mac. */
  keys: string[];
  /** For key shortcuts: the presses that do it. Copy, paste and mouse shortcuts have none. */
  combos?: KeyCombo[];
  /** Only while the Pen has points placed: then these keys act on the outline. */
  isPenOnly?: boolean;
};

const ARROWS = ['arrowleft', 'arrowright', 'arrowup', 'arrowdown'];

const toolShortcuts: Shortcut[] = TOOLS.filter((t) => t.isReady && t.shortcut).map((t) => ({
  id: `tool:${t.id}` as const,
  group: 'Tools' as const,
  label: t.label,
  keys: [(t.shortcut ?? '').toUpperCase()],
  combos: [{ key: t.shortcut ?? '', mod: false, alt: false }],
}));

export const SHORTCUTS: readonly Shortcut[] = [
  ...toolShortcuts,
  { id: 'pen-close', group: 'Pen', label: 'Close the outline', keys: ['Enter'], combos: [{ key: 'enter', mod: false }], isPenOnly: true },
  { id: 'pen-remove-point', group: 'Pen', label: 'Remove the last point', keys: ['Backspace', 'Delete'], combos: [{ key: 'backspace', mod: false }, { key: 'delete', mod: false }], isPenOnly: true },
  { id: 'pen-clear', group: 'Pen', label: 'Clear the points', keys: ['Esc'], combos: [{ key: 'escape', mod: false }], isPenOnly: true },
  { id: 'copy-layers', group: 'Layers', label: 'Copy the selected layers (to another option or project too)', keys: ['Mod+C'] },
  { id: 'paste', group: 'Layers', label: 'Paste copied layers, or an image from the clipboard as a new layer', keys: ['Mod+V'] },
  { id: 'duplicate', group: 'Layers', label: 'Duplicate the selected layers', keys: ['Mod+J', 'Mod+D'], combos: [{ key: 'j', mod: true, alt: false }, { key: 'd', mod: true, alt: false }] },
  { id: 'delete', group: 'Layers', label: 'Delete the selected layers', keys: ['Delete', 'Backspace'], combos: [{ key: 'delete', mod: false }, { key: 'backspace', mod: false }] },
  { id: 'select-all', group: 'Layers', label: 'Select all layers', keys: ['Mod+A'], combos: [{ key: 'a', mod: true, alt: false, shift: false }] },
  { id: 'group', group: 'Layers', label: 'Group the selected layers', keys: ['Mod+G'], combos: [{ key: 'g', mod: true, shift: false, alt: false }] },
  { id: 'ungroup', group: 'Layers', label: 'Ungroup, or take layers out of their group', keys: ['Mod+Shift+G'], combos: [{ key: 'g', mod: true, shift: true, alt: false }] },
  { id: 'clip', group: 'Layers', label: 'Clip to the layer below, or release', keys: ['Mod+Alt+G'], combos: [{ key: 'g', mod: true, alt: true }] },
  { id: 'forward', group: 'Layers', label: 'Bring forward one step', keys: [']'], combos: [{ key: ']', mod: false, alt: false }] },
  { id: 'backward', group: 'Layers', label: 'Send backward one step', keys: ['['], combos: [{ key: '[', mod: false, alt: false }] },
  { id: 'front', group: 'Layers', label: 'Bring to the front', keys: ['Shift+]'], combos: [{ key: '}', mod: false, alt: false }] },
  { id: 'back', group: 'Layers', label: 'Send to the back', keys: ['Shift+['], combos: [{ key: '{', mod: false, alt: false }] },
  { id: 'nudge', group: 'Layers', label: 'Move the selection 1 unit', keys: ['Arrow keys'], combos: ARROWS.map((key) => ({ key, mod: false, alt: false, shift: false })) },
  { id: 'nudge-10', group: 'Layers', label: 'Move the selection 10 units', keys: ['Shift+Arrow keys'], combos: ARROWS.map((key) => ({ key, mod: false, alt: false, shift: true })) },
  { id: 'copy-style', group: 'Layers', label: 'Copy style', keys: ['Mod+Alt+C'], combos: [{ key: 'c', mod: true, alt: true }] },
  { id: 'paste-style', group: 'Layers', label: 'Paste style', keys: ['Mod+Alt+V'], combos: [{ key: 'v', mod: true, alt: true }] },
  { id: 'undo', group: 'Edit', label: 'Undo last change', keys: ['Mod+Z'], combos: [{ key: 'z', mod: true, shift: false, alt: false }] },
  { id: 'redo', group: 'Edit', label: 'Redo', keys: ['Mod+Shift+Z', 'Mod+Y'], combos: [{ key: 'z', mod: true, shift: true, alt: false }, { key: 'y', mod: true, alt: false }] },
  { id: 'escape', group: 'Edit', label: 'Drop the outline; again: deselect and go back to Move', keys: ['Esc'], combos: [{ key: 'escape', mod: false }] },
  { id: 'drop-files', group: 'Edit', label: 'Drop image files on the canvas to add them where you drop', keys: ['Drag and drop'] },
  { id: 'shift-click', group: 'Canvas', label: 'Add a layer to the selection', keys: ['Shift+Click'] },
  { id: 'direct-click', group: 'Canvas', label: 'Pick one layer inside a group', keys: ['Mod+Click'] },
  { id: 'constrain', group: 'Canvas', label: 'Square, circle or straight arrow while drawing a shape', keys: ['Shift+Drag'] },
  { id: 'no-snap', group: 'Canvas', label: 'Move without snapping to edges and centre lines', keys: ['Mod+Drag'] },
  { id: 'alt-zoom', group: 'Canvas', label: 'Zoom out with the Zoom tool', keys: ['Alt+Click'] },
  { id: 'clone-source', group: 'Canvas', label: 'Retouch Clone: pick where the sample is taken', keys: ['Alt+Click'] },
  { id: 'help', group: 'Help', label: 'Show keyboard shortcuts', keys: ['?'], combos: [{ key: '?', mod: false, alt: false }] },
];

type KeyPress = { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean };

function matches(combo: KeyCombo, e: KeyPress): boolean {
  const isMod = e.ctrlKey || e.metaKey;
  if (e.key.toLowerCase() !== combo.key) return false;
  if (combo.mod !== undefined && combo.mod !== isMod) return false;
  if (combo.alt !== undefined && combo.alt !== e.altKey) return false;
  if (combo.shift !== undefined && combo.shift !== e.shiftKey) return false;
  return true;
}

/**
 * What a key press does on the Design screen, or null. While the Pen has points placed, its
 * keys come first; otherwise the Pen's keys do nothing and the general ones apply.
 */
export function matchShortcut(e: KeyPress, context: { isPenPlacing: boolean }): KeyActionId | null {
  const candidates = SHORTCUTS.filter((s) => s.combos && (s.isPenOnly ? context.isPenPlacing : true));
  const ordered = context.isPenPlacing ? [...candidates.filter((s) => s.isPenOnly), ...candidates.filter((s) => !s.isPenOnly)] : candidates;
  const found = ordered.find((s) => s.combos?.some((c) => matches(c, e)));
  return found ? (found.id as KeyActionId) : null;
}

export type ToolShortcutId = `tool:${ToolId}`;
/** The key shortcuts the Design screen handles itself; tools only switch the tool. */
export type KeyHandlerId = Exclude<KeyActionId, ToolShortcutId>;

export function isToolShortcut(id: KeyActionId): id is ToolShortcutId {
  return id.startsWith('tool:');
}

/** The tool a tool shortcut switches to, or null. */
export function toolOfShortcut(id: KeyActionId): ToolId | null {
  if (!isToolShortcut(id)) return null;
  return TOOLS.find((t) => `tool:${t.id}` === id)?.id ?? null;
}

/** "Mod" as this computer names it. */
export function keyLabel(keys: string, isMac: boolean): string {
  return keys.replace(/Mod\+/g, isMac ? '⌘' : 'Ctrl+').replace(/Alt\+/g, isMac ? '⌥' : 'Alt+');
}

export function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}
