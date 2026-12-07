import { isOrgFontRef, orgFontFileId, renderFontFamily, type DesignDocument, type Layer } from '@thumbdesk/shared';
import { fileUrl } from '@/lib/api';

/** Decoded images by file id. Files are content-addressed and immutable, so caching forever is safe. */
export type Assets = ReadonlyMap<string, ImageBitmap>;

const cache = new Map<string, Promise<ImageBitmap>>();

export function loadImage(fileId: string): Promise<ImageBitmap> {
  let pending = cache.get(fileId);
  if (!pending) {
    pending = fetch(fileUrl(fileId))
      .catch(() => {
        // fetch rejects with a browser-specific message; say the cause in the user's words.
        throw new Error('Không tải được ảnh vì mất kết nối tới máy chủ.');
      })
      .then((r) => {
        if (!r.ok) throw new Error(`Không tải được ảnh (${r.status}).`);
        return r.blob();
      })
      .then((blob) => createImageBitmap(blob));
    pending.catch(() => cache.delete(fileId));
    cache.set(fileId, pending);
  }
  return pending;
}

function walk(layers: Layer[], visit: (layer: Layer) => void): void {
  for (const layer of layers) {
    visit(layer);
    if (layer.kind === 'group') walk(layer.children, visit);
  }
}

export function documentFileIds(doc: DesignDocument): string[] {
  const ids = new Set<string>();
  walk(doc.layers, (layer) => {
    if (layer.kind !== 'image') return;
    ids.add(layer.fileId);
    if (layer.maskFileId) ids.add(layer.maskFileId);
    if (layer.editedFileId) ids.add(layer.editedFileId);
  });
  return [...ids];
}

export function documentFonts(doc: DesignDocument): string[] {
  const fonts = new Set<string>();
  walk(doc.layers, (layer) => {
    if (layer.kind === 'text') fonts.add(layer.fontFamily);
  });
  return [...fonts];
}

export async function loadAssets(fileIds: string[]): Promise<Map<string, ImageBitmap>> {
  const entries = await Promise.all(fileIds.map(async (id) => [id, await loadImage(id)] as const));
  return new Map(entries);
}

const fontCache = new Map<string, Promise<unknown>>();

/**
 * One letter from each part a web font is split into (latin, latin-ext, Vietnamese; see
 * fonts.css). The browser loads only the parts the sample text needs, and a canvas does not
 * wait for a missing part: it draws those letters in another font, so every part is asked for.
 */
const FONT_PARTS_SAMPLE = 'Aa Āā ổịđ';

/**
 * An organisation's uploaded font (docs/12 #3), fetched with the session like any file and
 * added under the name both renderers draw it by (renderFontFamily). A font that cannot be
 * fetched is left out; its text is drawn in the fallback font.
 */
async function loadOrgFont(fontFamily: string): Promise<void> {
  if (!isOrgFontRef(fontFamily)) return;
  const response = await fetch(fileUrl(orgFontFileId(fontFamily)));
  if (!response.ok) throw new Error(`Không tải được font (${response.status}).`);
  const face = new FontFace(renderFontFamily(fontFamily), await response.arrayBuffer());
  document.fonts.add(await face.load());
}

/** Text is drawn on a canvas, so its web font must be loaded before the first draw. */
export function loadFonts(families: string[]): Promise<unknown> {
  return Promise.all(
    families.map((family) => {
      let pending = fontCache.get(family);
      if (!pending) {
        pending = (isOrgFontRef(family) ? loadOrgFont(family) : document.fonts.load(`64px "${family}"`, FONT_PARTS_SAMPLE)).catch(() => undefined);
        fontCache.set(family, pending);
      }
      return pending;
    }),
  );
}

export async function loadDocumentAssets(doc: DesignDocument): Promise<Map<string, ImageBitmap>> {
  const [assets] = await Promise.all([loadAssets(documentFileIds(doc)), loadFonts(documentFonts(doc))]);
  return assets;
}
