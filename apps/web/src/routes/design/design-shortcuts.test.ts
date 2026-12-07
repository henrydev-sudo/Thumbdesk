import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isToolShortcut, matchShortcut, SHORTCUTS, toolOfShortcut, type KeyActionId } from './design-shortcuts';
import { TOOLS } from './tools';

const press = (key: string, mods: { ctrl?: boolean; meta?: boolean; shift?: boolean; alt?: boolean } = {}) => ({
  key,
  ctrlKey: Boolean(mods.ctrl),
  metaKey: Boolean(mods.meta),
  shiftKey: Boolean(mods.shift),
  altKey: Boolean(mods.alt),
});
const idle = { isPenPlacing: false };
const placing = { isPenPlacing: true };

test('every ready tool with a key is in the list, and its key picks it', () => {
  for (const tool of TOOLS.filter((t) => t.isReady && t.shortcut)) {
    const entry = SHORTCUTS.find((s) => s.id === `tool:${tool.id}`);
    assert.ok(entry, `${tool.label} is listed`);
    assert.deepEqual(entry.keys, [tool.shortcut?.toUpperCase()]);
    const action = matchShortcut(press(tool.shortcut ?? ''), idle);
    assert.equal(action, `tool:${tool.id}`);
    assert.equal(action && toolOfShortcut(action), tool.id);
  }
});

test('the keys do what the list says', () => {
  const cases: Array<[ReturnType<typeof press>, KeyActionId | null, { isPenPlacing: boolean }?]> = [
    [press('j', { ctrl: true }), 'duplicate'],
    [press('d', { meta: true }), 'duplicate'],
    [press('?', { shift: true }), 'help'],
    [press('z', { ctrl: true }), 'undo'],
    [press('Z', { ctrl: true, shift: true }), 'redo'],
    [press('y', { ctrl: true }), 'redo'],
    [press('g', { ctrl: true }), 'group'],
    [press('G', { ctrl: true, shift: true }), 'ungroup'],
    [press('g', { ctrl: true, alt: true }), 'clip'],
    [press('c', { ctrl: true, alt: true }), 'copy-style'],
    [press('v', { ctrl: true, alt: true }), 'paste-style'],
    [press('a', { ctrl: true }), 'select-all'],
    [press(']'), 'forward'],
    [press('{', { shift: true }), 'back'],
    [press('ArrowLeft'), 'nudge'],
    [press('ArrowLeft', { shift: true }), 'nudge-10'],
    [press('Delete'), 'delete'],
    [press('Escape'), 'escape'],
    // While the Pen places points its keys come first.
    [press('Escape'), 'pen-clear', placing],
    [press('Backspace'), 'pen-remove-point', placing],
    [press('Enter'), 'pen-close', placing],
    [press('Enter'), null],
    // Copy and paste of layers come through the browser's copy and paste events, not keydown.
    [press('c', { ctrl: true }), null],
    [press('v', { ctrl: true }), null],
    // A tool key with Ctrl is not the tool.
    [press('v', { ctrl: true, alt: false }), null],
    [press('b', { alt: true }), null],
  ];
  for (const [e, expected, context] of cases) {
    assert.equal(matchShortcut(e, context ?? idle), expected, `${e.ctrlKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.key}`);
  }
});

test('no two shortcuts answer to the same key press', () => {
  const seen = new Map<string, string>();
  for (const s of SHORTCUTS) {
    for (const c of s.combos ?? []) {
      // Pen keys only apply while placing points; they are allowed to share keys with the general ones.
      const sig = `${s.isPenOnly ? 'pen:' : ''}${c.key}|${c.mod ?? '*'}|${c.alt ?? '*'}|${c.shift ?? '*'}`;
      assert.ok(!seen.has(sig), `${s.id} and ${seen.get(sig)} both use ${sig}`);
      seen.set(sig, s.id);
    }
  }
});

test('the Design key handler has an action for every key in the list, and reads keys only through it', () => {
  const source = readFileSync(new URL('./DesignPage.tsx', import.meta.url), 'utf8');
  const start = source.indexOf('const handlers: Record<KeyHandlerId');
  const end = source.indexOf("window.addEventListener('keydown', onKey)", start);
  assert.ok(start > 0 && end > start, 'the handler table is in DesignPage.tsx');
  const body = source.slice(start, end);
  const handled = new Set([...body.matchAll(/^ {6}'?([a-z0-9-]+)'?: /gm)].map((m) => m[1]));
  const listed = SHORTCUTS.filter((s) => s.combos && !isToolShortcut(s.id as KeyActionId)).map((s) => s.id);
  assert.deepEqual([...handled].sort(), [...new Set(listed)].sort());
  assert.ok(body.includes('matchShortcut(e'), 'keys are matched through the shared table');
  assert.ok(!/e\.key ===/.test(body), 'no key is read outside the table');
});
