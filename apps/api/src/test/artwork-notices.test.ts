/**
 * The ownership statement names the ready-made artwork a design uses (docs/12 #7): Twemoji's
 * CC-BY 4.0 licence must be named wherever an emoji is used.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DesignDocument, ShapeLayer } from '@thumbdesk/shared';
import { artworkNotices } from '../modules/exports/artwork-notices.js';

const base = { isVisible: true, isLocked: false, opacity: 1, transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }, provenance: { origin: 'user' as const } };
const shape = (id: string, kind: ShapeLayer['shape'], glyphId?: string): ShapeLayer => ({ ...base, id, name: id, kind: 'shape', shape: kind, glyphId, width: 100, height: 100, isFilled: true, fill: '#FFFFFF', strokeColor: '#FFFFFF', strokeWidth: 0 });
const doc = (layers: ShapeLayer[]): DesignDocument => ({ width: 1280, height: 720, layers });

test('a design with emoji names Twemoji and CC-BY 4.0; one without says nothing', () => {
  assert.deepEqual(artworkNotices(doc([shape('a', 'rectangle')])), []);
  const notices = artworkNotices(doc([shape('a', 'emoji', '1f525'), shape('b', 'emoji', '1f525'), shape('c', 'emoji', '1f631')]));
  assert.equal(notices.length, 1);
  assert.match(notices[0] ?? '', /Twemoji/);
  assert.match(notices[0] ?? '', /CC-BY 4\.0/);
  assert.match(notices[0] ?? '', /Twitter, Inc and other contributors/);
  assert.match(notices[0] ?? '', /dùng 2 emoji/, 'each emoji counted once');
  const both = artworkNotices(doc([shape('a', 'icon', 'fire'), shape('b', 'emoji', '1f525')]));
  assert.equal(both.length, 2);
  assert.match(both[1] ?? '', /Lucide.*ISC/);
});
