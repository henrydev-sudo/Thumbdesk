import type { DesignDocument } from '@thumbdesk/shared';
import { useEffect, useRef, useState } from 'react';
import { loadDocumentAssets } from '@/canvas/assets';
import { renderPng } from '@/canvas/render';

/**
 * JPG quality YouTube's own thumbnail files are close to (i.ytimg.com serves 4:2:0 JPGs around
 * this quality). The design goes through the same loss, so it sits in the feed with the same
 * softness and colour bleed as the videos next to it, not crisper than them.
 */
export const YOUTUBE_JPEG_QUALITY = 0.82;

/** The design as YouTube would serve it: a 1280 × 720 JPG, as an object URL for an <img>. Null while it is made. */
export function useYoutubePicture(doc: DesignDocument | null): { url: string | null; error: string | null } {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = useRef<string | null>(null);
  // The last picture is freed when the page closes.
  useEffect(() => () => {
    if (shown.current) URL.revokeObjectURL(shown.current);
  }, []);
  useEffect(() => {
    if (!doc) return undefined;
    let isLive = true;
    // Edits come in bursts; the picture is made once they settle.
    const timer = window.setTimeout(async () => {
      try {
        const png = await renderPng(doc, await loadDocumentAssets(doc));
        const bitmap = await createImageBitmap(png);
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D is not available');
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        const jpg = await canvas.convertToBlob({ type: 'image/jpeg', quality: YOUTUBE_JPEG_QUALITY });
        if (!isLive) return;
        // The previous picture stays on screen until this one is ready, then it is freed.
        const previous = shown.current;
        shown.current = URL.createObjectURL(jpg);
        setUrl(shown.current);
        if (previous) URL.revokeObjectURL(previous);
        setError(null);
      } catch (e) {
        if (isLive) setError(e instanceof Error ? e.message : 'Không dựng được ảnh.');
      }
    }, 250);
    return () => {
      isLive = false;
      window.clearTimeout(timer);
    };
  }, [doc]);
  return { url, error };
}
