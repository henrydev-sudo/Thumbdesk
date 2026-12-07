import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyPatch, type DesignDocument, type Layer } from '@thumbdesk/shared';
import { copyStyle, pasteStyleChanges } from './layer-style';

const base = { isVisible: true, isLocked: false, opacity: 1, transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }, provenance: { origin: 'user' } };
const title = {
  ...base,
  id: 't1',
  name: 'Title',
  kind: 'text',
  text: 'HELLO',
  fontFamily: 'Anton',
  fontSize: 120,
  fill: '#ffffff',
  strokeColor: '#000000',
  strokeWidth: 8,
  italic: true,
  blendMode: 'screen',
  fillGradient: { from: '#ffffff', to: '#ffd400', angle: 90 },
  effects: [{ id: 'e1', isVisible: true, kind: 'glow', color: '#ff0000', opacity: 0.8, size: 20 }],
} as unknown as Layer;
const plain = { ...base, id: 't2', name: 'Sub', kind: 'text', text: 'world', fontFamily: 'Inter', fontSize: 40, fill: '#00ff00' } as unknown as Layer;
const box = { ...base, id: 's1', name: 'Box', kind: 'shape', shape: 'rectangle', width: 10, height: 10, isFilled: true, fill: '#123456', strokeColor: '#000000', strokeWidth: 0 } as unknown as Layer;

test('paste style copies the look but not the words or the font size', () => {
  const style = copyStyle(title);
  assert.ok(style);
  const changes = pasteStyleChanges(style, plain);
  assert.ok(changes);
  const doc = applyPatch({ width: 1280, height: 720, layers: [plain] } as DesignDocument, [{ op: 'updateLayer', layerId: 't2', changes }]);
  const after = doc.layers[0] as Extract<Layer, { kind: 'text' }>;
  assert.equal(after.text, 'world');
  assert.equal(after.fontSize, 40);
  assert.equal(after.fontFamily, 'Anton');
  assert.equal(after.strokeWidth, 8);
  assert.equal(after.italic, true);
  assert.equal(after.blendMode, 'screen');
  assert.deepEqual(after.fillGradient, { from: '#ffffff', to: '#ffd400', angle: 90 });
  assert.equal(after.effects?.length, 1);
  assert.notEqual(after.effects?.[0]?.id, 'e1');
});

test('text style on a shape takes only the fill, outline, gradient and effects', () => {
  const style = copyStyle(title);
  assert.ok(style);
  const changes = pasteStyleChanges(style, box);
  assert.ok(changes);
  assert.equal('fontFamily' in changes, false);
  assert.equal(changes.fill, '#ffffff');
  applyPatch({ width: 1280, height: 720, layers: [box] } as DesignDocument, [{ op: 'updateLayer', layerId: 's1', changes }]);
});

test('pasting a plain style removes the gradient; the same style twice changes nothing', () => {
  const style = copyStyle(plain);
  assert.ok(style);
  const changes = pasteStyleChanges(style, title);
  assert.equal(changes?.fillGradient, null);
  assert.equal(pasteStyleChanges(style, plain), null);
});
