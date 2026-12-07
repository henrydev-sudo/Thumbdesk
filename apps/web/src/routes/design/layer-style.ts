import { DEFAULT_TEXT_LINE_HEIGHT, uuidv7, type BlendMode, type Gradient, type Layer, type LayerChanges, type LayerEffect, type TextLayer } from '@thumbdesk/shared';

/**
 * A layer's look, copied to paste on other layers (Copy style / Paste style, docs/11): colours,
 * outline, gradient, font and spacing, shadow, effects, blend mode and opacity. Never the
 * content, size, place, fades or hand edits, and never the font size.
 */
export type LayerStyle = {
  fromName: string;
  opacity: number;
  blendMode: BlendMode;
  effects: LayerEffect[];
  /** Fill and outline of a text or shape layer. */
  paint?: { fill: string; strokeColor: string; strokeWidth: number; fillGradient: Gradient | null };
  /** Type settings of a text layer. */
  type?: Pick<TextLayer, 'fontFamily' | 'shadow' | 'letterSpacing' | 'lineHeight' | 'italic' | 'align'>;
};

const NO_SHADOW = { color: 'rgba(0,0,0,0)', blur: 0, x: 0, y: 0 };

/** The style of a photo, text, shape or drawing layer; null for adjustments. */
export function copyStyle(layer: Layer): LayerStyle | null {
  if (layer.kind !== 'image' && layer.kind !== 'text' && layer.kind !== 'shape' && layer.kind !== 'paint') return null;
  const base = { fromName: layer.name, opacity: layer.opacity, blendMode: layer.blendMode ?? 'normal', effects: layer.effects ?? [] };
  if (layer.kind === 'text') {
    return {
      ...base,
      paint: { fill: layer.fill, strokeColor: layer.strokeColor ?? '#000000', strokeWidth: layer.strokeWidth ?? 0, fillGradient: layer.fillGradient ?? null },
      type: { fontFamily: layer.fontFamily, shadow: layer.shadow, letterSpacing: layer.letterSpacing, lineHeight: layer.lineHeight, italic: layer.italic, align: layer.align },
    };
  }
  if (layer.kind === 'shape') return { ...base, paint: { fill: layer.fill, strokeColor: layer.strokeColor, strokeWidth: layer.strokeWidth, fillGradient: layer.fillGradient ?? null } };
  return base;
}

/** What pasting `style` changes on `target`: only what that kind of layer has. Null when nothing would change or the layer cannot take a style. */
export function pasteStyleChanges(style: LayerStyle, target: Layer): LayerChanges | null {
  if (target.kind !== 'image' && target.kind !== 'text' && target.kind !== 'shape' && target.kind !== 'paint') return null;
  // Each layer gets its own effect ids.
  const changes: LayerChanges = { opacity: style.opacity, blendMode: style.blendMode, effects: style.effects.map((e) => ({ ...e, id: uuidv7() })) };
  if (style.paint && (target.kind === 'text' || target.kind === 'shape')) {
    Object.assign(changes, { fill: style.paint.fill, strokeColor: style.paint.strokeColor, strokeWidth: style.paint.strokeWidth, fillGradient: style.paint.fillGradient });
    if (target.kind === 'shape' && style.paint.strokeWidth === 0) changes.isFilled = true;
  }
  if (style.type && target.kind === 'text') {
    Object.assign(changes, {
      fontFamily: style.type.fontFamily,
      shadow: style.type.shadow ?? NO_SHADOW,
      letterSpacing: style.type.letterSpacing ?? 0,
      lineHeight: style.type.lineHeight ?? DEFAULT_TEXT_LINE_HEIGHT,
      italic: style.type.italic ?? false,
      align: style.type.align ?? 'left',
    });
  }
  // Leave out what is already so; an absent field counts as its default.
  const current = target as unknown as Record<string, unknown>;
  const defaults: Record<string, unknown> = { blendMode: 'normal', effects: [], fillGradient: null, strokeColor: '#000000', strokeWidth: 0, shadow: NO_SHADOW, letterSpacing: 0, lineHeight: DEFAULT_TEXT_LINE_HEIGHT, italic: false, align: 'left' };
  const kept = Object.entries(changes).filter(([key, value]) => {
    // Fresh effect ids differ every time; compare the effects without them.
    if (key === 'effects') return JSON.stringify(((current.effects ?? []) as LayerEffect[]).map(({ id: _id, ...e }) => e)) !== JSON.stringify((value as LayerEffect[]).map(({ id: _id, ...e }) => e));
    return JSON.stringify(current[key] ?? defaults[key]) !== JSON.stringify(value);
  });
  return kept.length > 0 ? (Object.fromEntries(kept) as LayerChanges) : null;
}
