import { CANVAS_HEIGHT, CANVAS_WIDTH, type DesignDocument } from '@thumbdesk/shared';
import { useEffect, useRef } from 'react';
import { cn } from '@/lib/cn';
import { Skeleton } from '@/components/ui/feedback';
import { renderDocument } from './render';
import { useDocumentAssets } from './use-document-assets';

/**
 * A design drawn by the shared renderer at a given CSS width (16:9). Used for option
 * thumbnails, Before/After, the phone preview and the Evaluate and Export screens.
 */
export function DocumentView({
  document: doc,
  width,
  className,
  blur = 0,
  ariaLabel,
}: {
  document: DesignDocument | null | undefined;
  width: number;
  className?: string;
  blur?: number;
  ariaLabel?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { assets, error } = useDocumentAssets(doc);
  const height = Math.round((width * CANVAS_HEIGHT) / CANVAS_WIDTH);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !doc || !assets) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    renderDocument(ctx, doc, assets, { scale: (width * dpr) / CANVAS_WIDTH, background: '#000000' });
  }, [doc, assets, width, height]);

  if (error) {
    return (
      <div className={cn('flex items-center justify-center rounded bg-canvas-panel px-2 text-center text-xs text-danger', className)} style={{ width, height }}>
        {error}
      </div>
    );
  }
  return (
    <div className={cn('relative overflow-hidden rounded bg-black', className)} style={{ width, height }}>
      {!assets && <Skeleton className="absolute inset-0 rounded-none" />}
      <canvas
        ref={ref}
        role="img"
        aria-label={ariaLabel ?? 'Thumbnail preview'}
        style={{ width, height, filter: blur ? `blur(${blur}px)` : undefined }}
        className={cn('block', !assets && 'invisible')}
      />
    </div>
  );
}
