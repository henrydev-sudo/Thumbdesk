import { CANVAS_HEIGHT, CANVAS_WIDTH, TEMPLATE_GUIDE_PARTS, type StandardTemplate, type TemplateLayout } from '@thumbdesk/shared';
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

/**
 * A template's boxes drawn over the thumbnail it was read from, so the user can check that
 * the agent measured the right things. The picture is stretched to 16:9, as the agent saw it.
 */
export function TemplateOverPicture({ layout, imageUrl, className }: { layout: TemplateLayout; imageUrl: string; className?: string }) {
  const outline = 'absolute flex items-start rounded-[0.6cqw] border-2 border-dashed';
  const tag = 'rounded-br-[0.6cqw] px-[1cqw] py-[0.4cqw] font-medium leading-none text-[#0F1419]';
  // The text box has no height of its own: about one line and a half of its font size.
  const text = { x: layout.text.x, y: layout.text.y, width: layout.text.width, height: Math.min(CANVAS_HEIGHT - layout.text.y, layout.text.fontSize * 1.6) };
  const boxes = [
    layout.band ? { key: 'Band', box: layout.band, color: '#8FA3B8' } : null,
    layout.prop ? { key: 'Object', box: layout.prop, color: '#5FD3A8' } : null,
    layout.character ? { key: 'Person', box: layout.character, color: '#6FB7FF' } : null,
    { key: 'Words', box: text, color: '#FFD23F' },
  ].filter((b): b is { key: string; box: { x: number; y: number; width: number; height: number }; color: string } => b !== null);
  return (
    <div className={cn('relative aspect-video overflow-hidden rounded bg-surface-2', className)} style={{ containerType: 'inline-size' }}>
      <img src={imageUrl} alt="" className="h-full w-full object-fill" loading="lazy" />
      {boxes.map((b) => (
        <div key={b.key} className={outline} style={{ ...place(b.box), borderColor: b.color }}>
          <span className={tag} style={{ background: b.color, fontSize: '3cqw' }}>
            {b.key}
          </span>
        </div>
      ))}
    </div>
  );
}

/** What goes in each part of a template, as labelled lines; parts without text are left out. */
export function TemplateGuideLines({ template, className }: { template: Pick<StandardTemplate, 'guide'>; className?: string }) {
  const lines = TEMPLATE_GUIDE_PARTS.filter((p) => template.guide?.[p.key].trim());
  if (lines.length === 0) return null;
  return (
    <dl className={cn('space-y-1 text-xs', className)}>
      {lines.map((p) => (
        <div key={p.key} className="grid grid-cols-[5.5rem_1fr] gap-2">
          <dt className="text-text-3">{p.label}</dt>
          <dd className="text-text-2">{template.guide?.[p.key]}</dd>
        </div>
      ))}
    </dl>
  );
}
