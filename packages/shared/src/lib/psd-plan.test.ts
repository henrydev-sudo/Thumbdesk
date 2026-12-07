import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DesignDocument, Layer } from '../schemas/design-document.js';
import { buildPsdPlan, type PsdPlanInput } from './psd-plan.js';

const T = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 };
const base = { isVisible: true, isLocked: false, opacity: 1, transform: T, provenance: { origin: 'user' as const } };

function input(document: DesignDocument): PsdPlanInput {
  return {
    document,
    psdOptions: { keepTextEditable: true, keepMasks: true, embedOriginals: false },
    rejectedOptions: [],
    sourceImages: [],
    names: { userNames: {} },
    viewerUserId: 'u',
    decidedByName: 'Henry',
  } as unknown as PsdPlanInput;
}

test('docs/11: groups become PSD folders, special adjustments are baked, outlined words make text pixels', () => {
  const text = (id: string, extra: Record<string, unknown>): Layer => ({ ...base, id, name: id, kind: 'text', text: 'AB CD', fontFamily: 'Anton', fontSize: 80, fill: '#FFFFFF', ...extra }) as Layer;
  const doc: DesignDocument = {
    width: 1280,
    height: 720,
    groups: [{ id: 'g', name: 'Headline' }],
    layers: [
      text('plain', { groupId: 'g', styles: [{ start: 3, end: 5, fill: '#FF0000' }], blendMode: 'screen' }),
      text('outlined', { groupId: 'g', styles: [{ start: 0, end: 2, strokeColor: '#000000' }] }),
      { ...base, id: 'adj', name: 'Blur', kind: 'adjustment', brightness: 0, contrast: 0, saturation: 0, hue: 0, blur: 8 },
    ],
  };
  const plan = buildPsdPlan(input(doc));
  assert.equal(plan.length, 2);
  const [group, adjustment] = plan;
  assert.equal(group?.title, 'Group · Headline');
  assert.equal(group?.children.length, 2);
  const [plain, outlined] = group?.children ?? [];
  assert.deepEqual(plain?.render, { type: 'layer', layerId: 'plain', asText: true, separateMask: false });
  assert.match(plain?.note ?? '', /1 đoạn màu riêng.*hoà trộn Screen/);
  assert.deepEqual(outlined?.render, { type: 'layer', layerId: 'outlined', asText: false, separateMask: false });
  assert.match(outlined?.note ?? '', /viền màu riêng/);
  assert.deepEqual(adjustment?.render, { type: 'bakedAdjustment', layerId: 'adj' });
});

test('curves become a Curves layer on top of the slider layers; with blur they are baked with the rest', () => {
  const curves = { rgb: [{ x: 0, y: 0 }, { x: 64, y: 48 }, { x: 192, y: 210 }, { x: 255, y: 255 }] };
  const adj = (id: string, extra: Record<string, unknown>): Layer => ({ ...base, id, name: id, kind: 'adjustment', brightness: 0, contrast: 0, saturation: 0, hue: 0, ...extra }) as Layer;
  const doc: DesignDocument = { width: 1280, height: 720, layers: [adj('only', { curves }), adj('both', { curves, saturation: 20 }), adj('blurred', { curves, blur: 4 })] };
  const plan = buildPsdPlan(input(doc));
  assert.deepEqual(
    plan.map((e) => e.render),
    [
      { type: 'adjustment', layerId: 'only', adjustment: 'curves' },
      { type: 'adjustment', layerId: 'both', adjustment: 'curves' },
      { type: 'adjustment', layerId: 'both', adjustment: 'hue/saturation' },
      { type: 'bakedAdjustment', layerId: 'blurred' },
    ],
  );
  assert.match(plan[0]?.note ?? '', /Curves/);
});
