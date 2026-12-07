/**
 * How an option plan is laid out (docs/08 #4 and #5): the text in its corner, the person on
 * the other side, a second person, the prop and a graphic in the free part, and an arrow.
 * Pure layout: no database, no model.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CANVAS_HEIGHT, CANVAS_WIDTH, layerBounds, uuidv7, type Layer, type ShapeLayer, type SourceImage, type TextLayer } from '@thumbdesk/shared';
import { TEXT_CORNERS, buildDocumentFromPlan, textWidth } from '../modules/agents/shared/design-helpers.js';

const source = (layerKind: SourceImage['layerKind'], name: string, width: number, height: number): SourceImage => ({
  id: uuidv7(),
  projectId: uuidv7(),
  layerKind,
  originalFileName: `${name}.png`,
  fileId: uuidv7(),
  sha256: 'x',
  byteSize: 1,
  width,
  height,
  cutoutFileId: null,
  maskFileId: null,
  cutoutMethod: null,
  uploadedAt: new Date(0).toISOString(),
  originNote: null,
  copiedFromProjectId: null,
  channelAssetId: null,
});

const background = source('background', 'shop', 1920, 1080);
const nico = source('character', 'nico', 900, 1400);
const maeve = source('character', 'maeve', 800, 1300);
const card = source('prop', 'card', 1000, 640);
const terminal = source('graphic', 'card-terminal', 700, 900);
const sources = [background, nico, maeve, card, terminal];

const named = (layers: Layer[], prefix: string) => layers.find((l) => l.name.startsWith(prefix));
const boxOf = (layer: Layer | undefined) => {
  assert.ok(layer && layer.kind === 'image');
  const s = sources.find((x) => x.fileId === layer.fileId);
  assert.ok(s);
  return layerBounds(layer.transform, { width: s.width, height: s.height });
};

for (const corner of TEXT_CORNERS) {
  test(`text ${corner}: the person stands on the other side, everything the plan named is used and stays on the canvas`, () => {
    const doc = buildDocumentFromPlan(
      { text: 'ANH LÀ AI?', fill: '#FFFFFF', strokeColor: '#000000', textCorner: corner, italic: true, backgroundId: background.id, characterId: nico.id, secondCharacterId: maeve.id, propId: card.id, graphicId: terminal.id, hasArrow: true },
      sources,
    );
    const text = doc.layers[0] as TextLayer;
    assert.equal(text.kind, 'text');
    assert.equal(text.italic, true);
    const isRight = corner.endsWith('right');
    const isBottom = corner.startsWith('bottom');
    const textCentre = text.transform.x + textWidth(text) / 2;
    assert.equal(textCentre > CANVAS_WIDTH / 2, isRight, 'text on its side');
    assert.equal(text.transform.y > CANVAS_HEIGHT / 2, isBottom, 'text at its edge');

    const person = boxOf(named(doc.layers, 'Character ·'));
    const personCentre = (person.left + person.right) / 2;
    assert.equal(personCentre > CANVAS_WIDTH / 2, !isRight, 'the person is opposite the text');
    assert.ok(Math.abs(person.bottom - CANVAS_HEIGHT) < 2, 'standing on the bottom edge');

    for (const prefix of ['Character 2', 'Props', 'Graphic']) {
      const b = boxOf(named(doc.layers, prefix));
      assert.ok(b.left >= -1 && b.right <= CANVAS_WIDTH + 1 && b.top >= -1 && b.bottom <= CANVAS_HEIGHT + 25, `${prefix} stays on the canvas`);
    }
    const graphic = boxOf(named(doc.layers, 'Graphic'));
    const textBottom = text.transform.y + text.fontSize * 1.12;
    assert.ok(isBottom ? graphic.bottom <= text.transform.y : graphic.top >= textBottom, 'the graphic does not sit on the text');

    const arrow = named(doc.layers, 'Arrow') as ShapeLayer | undefined;
    assert.ok(arrow && arrow.kind === 'shape' && arrow.shape === 'arrow');
    assert.equal(arrow.provenance.origin, 'agent');
    // The arrow's tip points into the graphic's direction.
    const rad = (arrow.transform.rotation * Math.PI) / 180;
    const tip = { x: arrow.transform.x + arrow.width * Math.cos(rad) - (arrow.height / 2) * Math.sin(rad), y: arrow.transform.y + arrow.width * Math.sin(rad) + (arrow.height / 2) * Math.cos(rad) };
    const gc = { x: (graphic.left + graphic.right) / 2, y: (graphic.top + graphic.bottom) / 2 };
    const start = { x: arrow.transform.x - (arrow.height / 2) * Math.sin(rad), y: arrow.transform.y + (arrow.height / 2) * Math.cos(rad) };
    assert.ok(Math.hypot(tip.x - gc.x, tip.y - gc.y) < Math.hypot(start.x - gc.x, start.y - gc.y), 'the arrow points at the graphic');

    // Top first: text, arrow, graphic, people, prop, then the background at the bottom.
    assert.deepEqual(
      doc.layers.map((l) => l.name.split(' · ')[0]),
      ['Text', 'Arrow', 'Graphic', 'Character', 'Character 2', 'Props', 'Background'],
    );
    assert.ok(doc.layers.filter((l) => l.kind === 'image' && l.name !== `Background · shop`).every((l) => l.provenance.origin === 'user_photo'));
  });
}

test('a plan that names no extras gets none, and an id that is not one of the photos is ignored', () => {
  const doc = buildDocumentFromPlan(
    { text: 'Ai ngờ', fill: '#FFD23F', strokeColor: '#000000', backgroundId: background.id, characterId: nico.id, secondCharacterId: 'not-a-photo', propId: null, graphicId: nico.id, hasArrow: true },
    sources,
  );
  assert.deepEqual(doc.layers.map((l) => l.name.split(' · ')[0]), ['Text', 'Character', 'Background'], 'no target for the arrow, so no arrow');
  assert.equal((doc.layers[0] as TextLayer).italic, undefined);
});

test('long text goes onto two lines instead of shrinking to a small size', () => {
  const doc = buildDocumentFromPlan({ text: 'THẺ BỊ TỪ CHỐI', fill: '#FFFFFF', strokeColor: '#000000', backgroundId: background.id, characterId: nico.id, propId: null }, sources);
  const text = doc.layers[0] as TextLayer;
  assert.equal(text.text, 'THẺ BỊ\nTỪ CHỐI', 'the words are kept whole');
  assert.ok(text.fontSize >= 110, `big enough to read on a phone (${text.fontSize})`);
  const person = boxOf(named(doc.layers, 'Character'));
  assert.ok(text.transform.x + textWidth(text) <= person.left + 40, 'the text does not run over the person');
});
