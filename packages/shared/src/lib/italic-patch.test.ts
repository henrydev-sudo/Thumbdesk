import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyPatch, type DesignDocument } from '../schemas/design-document.js';

test('a text layer can be made italic and upright again; other layers cannot', () => {
  const base = { isVisible: true, isLocked: false, opacity: 1, transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }, provenance: { origin: 'user' as const } };
  const doc: DesignDocument = {
    width: 1280,
    height: 720,
    layers: [
      { ...base, id: 't', name: 'T', kind: 'text' as const, text: 'ẤN', fontFamily: 'Anton', fontSize: 100, fill: '#FFFFFF' },
      { ...base, id: 's', name: 'S', kind: 'shape' as const, shape: 'rectangle' as const, width: 10, height: 10, isFilled: true, fill: '#FFFFFF', strokeColor: '#000000', strokeWidth: 0 },
    ],
  };
  const italic = applyPatch(doc, [{ op: 'updateLayer', layerId: 't', changes: { italic: true } }]);
  assert.equal((italic.layers[0] as { italic?: boolean }).italic, true);
  const upright = applyPatch(italic, [{ op: 'updateLayer', layerId: 't', changes: { italic: false } }]);
  assert.equal((upright.layers[0] as { italic?: boolean }).italic, false);
  assert.throws(() => applyPatch(doc, [{ op: 'updateLayer', layerId: 's', changes: { italic: true } }]), /does not apply/);
});
