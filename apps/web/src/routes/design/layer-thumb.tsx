import { CANVAS_HEIGHT, CANVAS_WIDTH, type Layer } from '@thumbdesk/shared';
import { SlidersHorizontal } from 'lucide-react';
import { memo, useEffect, useRef } from 'react';
import type { Assets } from '@/canvas/assets';
import { renderDocument } from '@/canvas/render';

const WIDTH = 48;
const HEIGHT = Math.round((WIDTH * CANVAS_HEIGHT) / CANVAS_WIDTH);
const PIXEL_RATIO = 2;
const CHECKER = { backgroundImage: 'repeating-conic-gradient(#3a3a3a 0% 25%, #2b2b2b 0% 50%)', backgroundSize: '8px 8px' };

/**
 * The layer alone, drawn where it sits on the 16:9 canvas, over a checkerboard so empty
 * parts read as transparent. It goes through the same renderer as the canvas; a hidden
 * layer is still drawn so you can see what you are about to show again.
 */
export const LayerThumb = memo(function LayerThumb({ layer, assets }: { layer: Layer; assets: Assets | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const isDrawable = layer.kind !== 'adjustment' && assets !== null;
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx || !isDrawable || !assets) return;
    renderDocument(ctx, { width: CANVAS_WIDTH, height: CANVAS_HEIGHT, layers: [{ ...layer, isVisible: true }] }, assets, { scale: (WIDTH * PIXEL_RATIO) / CANVAS_WIDTH });
  }, [layer, assets, isDrawable]);
  return (
    <span className="flex shrink-0 items-center justify-center overflow-hidden rounded-sm border border-border" style={{ width: WIDTH, height: HEIGHT, ...CHECKER }} aria-hidden>
      {isDrawable ? (
        <canvas ref={canvas} width={WIDTH * PIXEL_RATIO} height={HEIGHT * PIXEL_RATIO} style={{ width: WIDTH, height: HEIGHT }} />
      ) : (
        <SlidersHorizontal className="h-3.5 w-3.5 text-text-3" />
      )}
    </span>
  );
});
