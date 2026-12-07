import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DesignDocument, Layer } from '../schemas/design-document.js';
import { splitOriginals } from './originals.js';

const T = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 };
const image = (id: string, fileId: string, provenance: Layer['provenance'], extra: Record<string, unknown> = {}): Layer =>
  ({ id, name: id, isVisible: true, isLocked: false, opacity: 1, transform: T, provenance, kind: 'image', fileId, ...extra }) as Layer;

const photos = [
  { id: 'face', fileId: 'f-face', cutoutFileId: 'f-face-cut' },
  { id: 'waitress', fileId: 'f-waitress', cutoutFileId: 'f-waitress-cut' },
  { id: 'background', fileId: 'f-bg', cutoutFileId: null },
  { id: 'terminal', fileId: 'f-terminal', cutoutFileId: null },
  { id: 'logo', fileId: 'f-logo', cutoutFileId: null },
];

test('docs/08 #19: photos the design shows are "used"; a photo whose layer was deleted is not', () => {
  const document: DesignDocument = {
    width: 1280,
    height: 720,
    layers: [
      // The face is shown through its cut-out, with the provenance pointing at the photo.
      image('face', 'f-face-cut', { origin: 'user_photo', sourceImageId: 'face' }),
      // An agent placed the background; the layer shows the photo itself.
      image('bg', 'f-bg', { origin: 'agent', agentId: 'layout' }),
      // A hidden layer is still in design.psd, so its photo counts as used.
      image('terminal', 'f-terminal', { origin: 'user_photo', sourceImageId: 'terminal' }, { isVisible: false }),
    ],
  };
  const { used, other } = splitOriginals(document, photos);
  assert.deepEqual(used.map((p) => p.id), ['face', 'background', 'terminal']);
  assert.deepEqual(other.map((p) => p.id), ['waitress', 'logo'], 'the waitress layer was deleted, the logo never placed');
});

test('photos inside a group layer count, and a picture an agent drew is no one\'s original', () => {
  const group = {
    id: 'g', name: 'g', isVisible: true, isLocked: false, opacity: 1, transform: T, provenance: { origin: 'user' }, kind: 'group',
    children: [image('w', 'f-waitress-cut', { origin: 'user' })],
  } as unknown as Layer;
  const document: DesignDocument = { width: 1280, height: 720, layers: [group, image('drawn', 'f-ai', { origin: 'agent', agentId: 'image' })] };
  const { used, other } = splitOriginals(document, photos);
  assert.deepEqual(used.map((p) => p.id), ['waitress']);
  assert.equal(other.length, 4);
  assert.deepEqual(splitOriginals({ width: 1280, height: 720, layers: [] }, []), { used: [], other: [] });
});
