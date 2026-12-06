import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DesignDocument, DesignEvent } from '@thumbdesk/shared';
import { filesPerChoice, historyEstimate } from './export-estimate';

test('each choice counts the files it puts in the zip', () => {
  const counts = { youtubeImages: 4, originals: 6 };
  assert.equal(filesPerChoice('youtube', counts), 4);
  assert.equal(filesPerChoice('originals', counts), 6);
  assert.equal(filesPerChoice('history', counts), 2);
  assert.equal(filesPerChoice('psd', counts), 1);
});

test('the history estimate grows with the design kept after every version', () => {
  const document = { width: 1280, height: 720, layers: [] } as unknown as DesignDocument;
  const event = (documentVersion: number | null) => ({ patch: null, documentVersion }) as unknown as DesignEvent;
  const few = historyEstimate([event(1), event(null)], document);
  const many = historyEstimate([event(1), event(2), event(3), event(null)], document);
  assert.ok(many > few);
  assert.ok(few > 20_000);
});
