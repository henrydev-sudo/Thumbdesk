import { z } from 'zod';
import { fontFamilySchema } from '../lib/fonts.js';
import { canonicalJson, uuidv7 } from '../lib/ids.js';
import { gradientSchema, layerEffectSchema, MAX_EFFECTS_PER_LAYER, shadowSchema, type LayerChanges, type TextLayer } from './design-document.js';

/**
 * A channel's named text style (docs/12 #8): the look of a text layer saved once and applied
 * to any text in one click. Only the look, never the words, the size or the place. (Not the
 * coloured word runs of lib/text-styles.ts, which live inside one text layer.)
 */

export const TEXT_STYLE_CASES = ['as_typed', 'upper', 'lower'] as const;
export type TextStyleCase = (typeof TEXT_STYLE_CASES)[number];

export const MAX_TEXT_STYLES_PER_CHANNEL = 40;

export const savedTextStyleSchema = z.object({
  fontFamily: fontFamilySchema,
  fill: z.string().min(1).max(40),
  /** Null: the plain fill. */
  fillGradient: gradientSchema.nullable(),
  strokeColor: z.string().min(1).max(40),
  /** 0: no outline. */
  strokeWidth: z.number().min(0).max(80),
  /** Null: no shadow. */
  shadow: shadowSchema.nullable(),
  effects: z.array(layerEffectSchema).max(MAX_EFFECTS_PER_LAYER),
  letterSpacing: z.number().min(-20).max(200),
  italic: z.boolean(),
  /** Capitals, small letters, or the letters as typed. */
  textCase: z.enum(TEXT_STYLE_CASES),
});
export type SavedTextStyle = z.infer<typeof savedTextStyleSchema>;

export const textStyleNameSchema = z.string().trim().min(1, 'Bạn đặt tên cho kiểu chữ').max(60);

export const channelTextStyleSchema = z.object({
  id: z.string(),
  channelId: z.string(),
  name: z.string(),
  style: savedTextStyleSchema,
  createdBy: z.object({ id: z.string(), name: z.string() }),
  createdAt: z.string(),
});
export type ChannelTextStyle = z.infer<typeof channelTextStyleSchema>;

export const createChannelTextStyleRequestSchema = z.object({ name: textStyleNameSchema, style: savedTextStyleSchema });
export type CreateChannelTextStyleRequest = z.infer<typeof createChannelTextStyleRequestSchema>;

/** A transparent shadow: how a patch says "no shadow" (patches cannot remove the field). */
export const NO_SHADOW = { color: 'rgba(0,0,0,0)', blur: 0, x: 0, y: 0 };

function hasShadow(shadow: TextLayer['shadow']): boolean {
  return Boolean(shadow) && !(shadow?.blur === 0 && shadow.x === 0 && shadow.y === 0 && /rgba\(0,\s*0,\s*0,\s*0\)/.test(shadow.color));
}

/** A text layer's look as a style to save. `textCase` is what the person picked: the letters do not say it. */
export function textStyleOf(layer: TextLayer, textCase: TextStyleCase): SavedTextStyle {
  const font = fontFamilySchema.safeParse(layer.fontFamily);
  return {
    fontFamily: font.success ? font.data : 'Anton',
    fill: layer.fill,
    fillGradient: layer.fillGradient ?? null,
    strokeColor: layer.strokeColor ?? '#000000',
    strokeWidth: layer.strokeColor ? (layer.strokeWidth ?? 0) : 0,
    shadow: layer.shadow && hasShadow(layer.shadow) ? layer.shadow : null,
    effects: layer.effects ?? [],
    letterSpacing: layer.letterSpacing ?? 0,
    italic: layer.italic ?? false,
    textCase,
  };
}

/** The text in the style's case; unchanged when the case would change its length (coloured runs count letters). */
function casedText(text: string, textCase: TextStyleCase): string {
  if (textCase === 'as_typed') return text;
  const next = textCase === 'upper' ? text.toLocaleUpperCase('vi') : text.toLocaleLowerCase('vi');
  return next.length === text.length ? next : text;
}

/**
 * What applying `style` changes on a text layer: one updateLayer, its provenance untouched.
 * Only what differs is listed; null when the layer already looks like that. Effects get ids
 * of their own on every layer.
 */
export function textStyleChanges(style: SavedTextStyle, layer: TextLayer): LayerChanges | null {
  const changes: LayerChanges = {
    fontFamily: style.fontFamily,
    fill: style.fill,
    fillGradient: style.fillGradient,
    strokeColor: style.strokeColor,
    strokeWidth: style.strokeWidth,
    shadow: style.shadow ?? NO_SHADOW,
    effects: style.effects.map((e) => ({ ...e, id: uuidv7() })),
    letterSpacing: style.letterSpacing,
    italic: style.italic,
    text: casedText(layer.text, style.textCase),
  };
  const current: Record<string, unknown> = {
    fontFamily: layer.fontFamily,
    fill: layer.fill,
    fillGradient: layer.fillGradient ?? null,
    strokeColor: layer.strokeColor ?? '#000000',
    strokeWidth: layer.strokeWidth ?? 0,
    shadow: layer.shadow ?? NO_SHADOW,
    effects: layer.effects ?? [],
    letterSpacing: layer.letterSpacing ?? 0,
    italic: layer.italic ?? false,
    text: layer.text,
  };
  // Stored documents may list an object's keys in another order: compare them sorted.
  const withoutIds = (effects: unknown) => canonicalJson(((effects ?? []) as Array<Record<string, unknown>>).map(({ id: _id, ...e }) => e));
  const kept = Object.entries(changes).filter(([key, value]) =>
    key === 'effects' ? withoutIds(current.effects) !== withoutIds(value) : canonicalJson(current[key]) !== canonicalJson(value),
  );
  return kept.length > 0 ? (Object.fromEntries(kept) as LayerChanges) : null;
}
