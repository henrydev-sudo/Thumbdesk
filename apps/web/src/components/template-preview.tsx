import { CANVAS_HEIGHT, CANVAS_WIDTH, type TemplateLayout } from '@thumbdesk/shared';
import { Box, User } from 'lucide-react';
import { cn } from '@/lib/cn';

const pct = (value: number, of: number) => `${(value / of) * 100}%`;

function place(box: { x: number; y: number; width: number; height: number }) {
  return { left: pct(box.x, CANVAS_WIDTH), top: pct(box.y, CANVAS_HEIGHT), width: pct(box.width, CANVAS_WIDTH), height: pct(box.height, CANVAS_HEIGHT) };
}

type TextLook = { fontFamily: string; fill: string; strokeColor: string };
const PLAIN_LOOK: TextLook = { fontFamily: 'Anton', fill: '#FFD23F', strokeColor: '#000000' };

/**
 * A design template drawn as a diagram: where the person, the object, the colour band and
 * the text go. Sizes follow the box's own width, so it reads the same at any size.
 * `fallbackLook` is the text style used when the template has none of its own.
 */
export function TemplatePreview({ layout, fallbackLook, className }: { layout: TemplateLayout; fallbackLook?: TextLook | null; className?: string }) {
  const look = layout.textStyle ?? fallbackLook ?? PLAIN_LOOK;
  const slot = 'absolute flex flex-col items-center justify-center gap-[1cqw] rounded-[1cqw] border border-dashed border-white/45 bg-white/10 text-white/70';
  return (
    <div className={cn('relative aspect-video overflow-hidden rounded bg-gradient-to-br from-[#46505f] to-[#2b313b]', className)} style={{ containerType: 'inline-size' }} aria-hidden>
      {layout.prop && (
        <div className={slot} style={place(layout.prop)}>
          <Box style={{ width: '9cqw', height: '9cqw' }} strokeWidth={1.5} />
          <span style={{ fontSize: '3.4cqw', lineHeight: 1 }}>Object</span>
        </div>
      )}
      {layout.character && (
        <div className={slot} style={place(layout.character)}>
          <User style={{ width: '12cqw', height: '12cqw' }} strokeWidth={1.5} />
          <span style={{ fontSize: '3.4cqw', lineHeight: 1 }}>Person</span>
        </div>
      )}
      {layout.band && <div className="absolute" style={{ ...place(layout.band), background: layout.band.fill, opacity: layout.band.opacity }} />}
      <div
        className="absolute whitespace-nowrap"
        style={{
          left: pct(layout.text.x, CANVAS_WIDTH),
          top: pct(layout.text.y, CANVAS_HEIGHT),
          width: pct(layout.text.width, CANVAS_WIDTH),
          textAlign: layout.text.align,
          fontFamily: `"${look.fontFamily}", sans-serif`,
          fontSize: `${(layout.text.fontSize / CANVAS_WIDTH) * 100}cqw`,
          lineHeight: 1.12,
          color: look.fill,
          WebkitTextStroke: `${(8 / CANVAS_WIDTH) * 100 * 2}cqw ${look.strokeColor}`,
          paintOrder: 'stroke fill',
        }}
      >
        TEXT
      </div>
    </div>
  );
}
