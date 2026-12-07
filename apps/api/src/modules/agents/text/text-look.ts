import * as z4 from 'zod/v4';
import {
  BUILT_IN_FONTS,
  darkerShade,
  MAX_EFFECTS_PER_LAYER,
  TEXT_FONTS,
  textStyleChanges,
  uuidv7,
  type ChannelTextStyle,
  type LayerChanges,
  type LayerEffect,
  type OrgFont,
  type TextLayer,
} from '@thumbdesk/shared';
import { clamp, hexOrUndefined } from '../shared/patch-guards.js';

/**
 * What the Text agent may use for the lettering (docs/12 #3 and #8): the bundled fonts, the
 * fonts the organisation uploaded, and the channel's saved text styles.
 */
export type TextLookChoices = { orgFonts: readonly OrgFont[]; styles: readonly ChannelTextStyle[] };

/** The Text agent's 3D depth is kept moderate; the user can go deeper by hand (MAX_EXTRUDE_DEPTH). */
export const AGENT_EXTRUDE_DEPTH = { min: 2, max: 40 } as const;

/** The answer fields for the lettering, added to each edit of the Text agent. */
export const textLookAnswerFields = {
  /** One of the allowed font names; null keeps the font. Ignored when textStyle is used. */
  font: z4.string().nullable(),
  /** The name of one of the channel's text styles; null applies none. */
  textStyle: z4.string().nullable(),
  /** 3D block letters; depth 0 removes them; null keeps what the layer has. */
  extrude: z4.object({ depth: z4.number(), angle: z4.number(), color: z4.string().nullable(), farColor: z4.string().nullable() }).nullable(),
};

export type TextLookEdit = { font: string | null; textStyle: string | null; extrude: { depth: number; angle: number; color: string | null; farColor: string | null } | null };

/** The fonts and styles as the prompt lists them. */
export function describeTextLookChoices(choices: TextLookChoices): string {
  const fonts = [
    ...TEXT_FONTS.map((f) => `"${f}" (${BUILT_IN_FONTS[f].look})`),
    ...choices.orgFonts.map((f) => `"${f.family}" (uploaded by the team, shown as ${f.ref} in the layer list${f.missingVietnamese.length > 0 ? `, lacks ${f.missingVietnamese.length} Vietnamese letters: avoid for Vietnamese text` : ''})`),
  ];
  const styles = choices.styles.map((s) => `"${s.name}"`);
  return [
    `Allowed fonts: ${fonts.join(', ')}.`,
    styles.length > 0 ? `The channel's saved text styles (font, colours, outline, shadow and effects in one): ${styles.join(', ')}.` : 'The channel has no saved text styles: textStyle must be null.',
  ].join('\n');
}

/** A font the agent named, as a layer's fontFamily: a bundled name or an uploaded font's ref; undefined when not allowed. */
export function allowedFont(name: string | null, orgFonts: readonly OrgFont[]): string | undefined {
  const wanted = name?.trim().toLowerCase();
  if (!wanted) return undefined;
  const builtIn = TEXT_FONTS.find((f) => f.toLowerCase() === wanted);
  if (builtIn) return builtIn;
  // The agent sees family names; it may also echo a ref it read in the layer list.
  return orgFonts.find((f) => f.family.toLowerCase() === wanted || f.ref === wanted)?.ref;
}

/** Where a new 3D depth goes in the effects list: under any outline or glow, as in Properties. */
function withExtrude(effects: readonly LayerEffect[], extrude: Extract<LayerEffect, { kind: 'extrude' }>): LayerEffect[] {
  const current = effects.findIndex((e) => e.kind === 'extrude');
  if (current >= 0) return effects.map((e, i) => (i === current ? { ...extrude, id: e.id } : e));
  if (effects.length >= MAX_EFFECTS_PER_LAYER) return [...effects];
  const at = effects.findIndex((e) => e.kind === 'stroke' || e.kind === 'glow');
  return at < 0 ? [...effects, extrude] : [...effects.slice(0, at), extrude, ...effects.slice(at)];
}

/**
 * The lettering changes of one Text agent edit, on top of `changes` it already proposes for
 * `layer`. A text style must be one of the channel's (by name, any letter case); when it is
 * used, it sets the font, colours, outline, shadow and effects, and the edit's own colours
 * are dropped. Unknown fonts and styles are left out and reported in `ignored`. 3D depth is
 * clamped to AGENT_EXTRUDE_DEPTH and its colour defaults to a darker shade of the fill.
 */
export function textLookChanges(edit: TextLookEdit, layer: TextLayer, changes: LayerChanges, choices: TextLookChoices): { changes: LayerChanges; ignored: string[] } {
  const ignored: string[] = [];
  let next: LayerChanges = { ...changes };
  const styleName = edit.textStyle?.trim();
  const style = styleName ? choices.styles.find((s) => s.name.toLowerCase() === styleName.toLowerCase()) : undefined;
  if (styleName && !style) ignored.push(`text style "${styleName}"`);
  if (style) {
    const { fill: _f, fillGradient: _g, strokeColor: _s, strokeWidth: _w, italic: _i, ...rest } = next;
    const text = typeof next.text === 'string' ? next.text : layer.text;
    next = { ...rest, ...(textStyleChanges(style.style, { ...layer, text }) ?? {}) };
    if (next.text === layer.text) delete next.text;
  } else if (edit.font !== null) {
    const font = allowedFont(edit.font, choices.orgFonts);
    if (!font) ignored.push(`font "${edit.font}"`);
    else if (font !== layer.fontFamily) next.fontFamily = font;
  }
  if (edit.extrude) {
    const effects = next.effects ?? layer.effects ?? [];
    if (!(edit.extrude.depth >= AGENT_EXTRUDE_DEPTH.min / 2)) {
      if (effects.some((e) => e.kind === 'extrude')) next.effects = effects.filter((e) => e.kind !== 'extrude');
    } else {
      const fill = typeof next.fill === 'string' ? next.fill : layer.fill;
      const farColor = hexOrUndefined(edit.extrude.farColor);
      const angle = Number.isFinite(edit.extrude.angle) ? ((((Math.round(edit.extrude.angle) + 180) % 360) + 360) % 360) - 180 : 45;
      next.effects = withExtrude(effects, {
        id: uuidv7(),
        isVisible: true,
        kind: 'extrude',
        color: hexOrUndefined(edit.extrude.color) ?? darkerShade(fill),
        ...(farColor ? { farColor } : {}),
        angle,
        depth: Math.round(clamp(edit.extrude.depth, AGENT_EXTRUDE_DEPTH.min, AGENT_EXTRUDE_DEPTH.max)),
        opacity: 1,
      });
    }
  }
  return { changes: next, ignored };
}
