import { CANVAS_HEIGHT, CANVAS_WIDTH, type DesignDocument, type Layer, type TextLayer } from '@thumbdesk/shared';

/**
 * Checks on what a model proposes before it becomes a patch. A model answer is data, not a
 * command: ids must exist, locked layers stay untouched, numbers stay in range.
 */

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

const HEX = /^#[0-9a-fA-F]{6}$/;
export function hexOrUndefined(value: string | undefined | null): string | undefined {
  return value && HEX.test(value.trim()) ? value.trim().toUpperCase() : undefined;
}

/** An unlocked top-level layer with this id and kind, or undefined. */
export function editableLayer<K extends Layer['kind']>(doc: DesignDocument, id: string, kind: K): Extract<Layer, { kind: K }> | undefined {
  const layer = doc.layers.find((l) => l.id === id);
  if (!layer || layer.isLocked || layer.kind !== kind) return undefined;
  return layer as Extract<Layer, { kind: K }>;
}

export function editableTextLayers(doc: DesignDocument): TextLayer[] {
  return doc.layers.filter((l): l is TextLayer => l.kind === 'text' && !l.isLocked);
}

/** Keeps at most `maxWords` words, so the brief's word limit holds whatever the model wrote. */
export function limitWords(text: string, maxWords: number): string {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
    .split(/(\s+)/)
    .reduce<{ out: string; words: number }>(
      (acc, part) => {
        if (/^\s+$/.test(part)) return acc.words < maxWords ? { ...acc, out: acc.out + part } : acc;
        return acc.words < maxWords ? { out: acc.out + part, words: acc.words + 1 } : acc;
      },
      { out: '', words: 0 },
    )
    .out.trim()
    .slice(0, 200);
}

/** Positions stay where at least part of the layer is on the canvas. */
export function clampX(x: number): number {
  return Math.round(clamp(x, -CANVAS_WIDTH / 2, CANVAS_WIDTH - 20));
}
export function clampY(y: number): number {
  return Math.round(clamp(y, -CANVAS_HEIGHT / 2, CANVAS_HEIGHT - 20));
}
