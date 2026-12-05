import {
  CANVAS_HEIGHT,
  CUTOUT_NOTES,
  CANVAS_WIDTH,
  OPTION_LABELS,
  OPTIONS_PER_ROUND,
  optionSlot,
  uuidv7,
  type AdjustmentLayer,
  type ChannelIdentity,
  type DesignDocument,
  type ImageLayer,
  type Layer,
  type OptionLabel,
  type SourceImage,
  type TemplateLayout,
  type TextLayer,
} from '@thumbdesk/shared';

/** Seed wording and colours per place in a round of options (optionSlot), as in the prototype. */
export const OPTION_STYLE: Record<'A' | 'B' | 'C', { words: string[]; fill: string; isFlipped: boolean }> = {
  A: { words: ['20 years', 'Still alive', 'Barn start'], fill: '#FFD23F', isFlipped: false },
  B: { words: ['It runs', 'Alive!', 'First start'], fill: '#FFFFFF', isFlipped: false },
  C: { words: ['Barn find', 'Woke up', 'It lives'], fill: '#7CFFB2', isFlipped: true },
};

export const BASE_TEXT_SIZE = 128;

/** Provenance note for a cut-out photo layer: says whether a model or the simulation made the mask. */
function cutoutNote(source: SourceImage): string | undefined {
  if (!source.maskFileId) return undefined;
  // Masks made before cutout_method existed all came from the simulated agent.
  return CUTOUT_NOTES[source.cutoutMethod ?? 'simulated'];
}

/** Margin between the text and the canvas edge. */
const TEXT_MARGIN = 56;

/** Rough average glyph width per font, as a share of the font size (on the wide side). */
const GLYPH_WIDTH: Record<string, number> = { Anton: 0.46, Inter: 0.56, 'JetBrains Mono': 0.6 };

/** Estimated drawn width of a text layer, outline and scale included. */
export function textWidth(layer: Pick<TextLayer, 'text' | 'fontFamily' | 'fontSize' | 'strokeWidth' | 'transform'>): number {
  const perChar = GLYPH_WIDTH[layer.fontFamily] ?? 0.5;
  const longest = Math.max(1, ...layer.text.split('\n').map((l) => l.length));
  return (longest * perChar * layer.fontSize + (layer.strokeWidth ?? 0) * 2) * Math.abs(layer.transform.scaleX);
}

export function textLayers(doc: DesignDocument): TextLayer[] {
  return doc.layers.filter((l): l is TextLayer => l.kind === 'text');
}

export function mainText(doc: DesignDocument): TextLayer | undefined {
  return textLayers(doc)[0];
}

/** The whole-canvas light and colour layer. Adjustments the user limited to one area are not it. */
export function adjustment(doc: DesignDocument): AdjustmentLayer | undefined {
  return doc.layers.find((l): l is AdjustmentLayer => l.kind === 'adjustment' && !l.region);
}

export function characterLayer(doc: DesignDocument): ImageLayer | undefined {
  return doc.layers.find((l): l is ImageLayer => l.kind === 'image' && l.name.startsWith('Character'));
}

/** Rough width of Anton text: about 0.46 em per character. */
export function estimateTextWidth(layer: TextLayer): number {
  return layer.fontSize * 0.46 * layer.text.length * Math.abs(layer.transform.scaleX);
}

/** Pixel size of a photo layer's picture: an uploaded photo, or a file an agent made (pictureSizes). */
export function imageSize(layer: ImageLayer, sources: SourceImage[], pictureSizes?: ReadonlyMap<string, { width: number; height: number }>): { width: number; height: number } {
  const known = pictureSizes?.get(layer.fileId);
  if (known) return known;
  const source = sources.find((s) => s.fileId === layer.fileId);
  return { width: source?.width ?? 1000, height: source?.height ?? 1000 };
}

const T = (x: number, y: number, scale: number) => ({ x, y, scaleX: scale, scaleY: scale, rotation: 0 });

function stem(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '');
}

/** What an option is made of: the words, their colours and font, which photos, which side. */
export type OptionPlan = {
  text: string;
  fill: string;
  strokeColor: string;
  /** Absent: Anton, the font options have always started with. */
  fontFamily?: string;
  /** Text on the right and the character on the right edge, instead of the left. */
  isFlipped: boolean;
  /** Absent or unknown: the first background. An option always has a background. */
  backgroundId?: string;
  /** Null: no character layer. Absent or unknown: the first character photo. */
  characterId?: string | null;
  /** Null: no prop layer. Absent or unknown: the first prop photo. */
  propId?: string | null;
};

/**
 * The plan in the channel's saved identity: its font, outline and letter case, and a text
 * colour from the identity (its text colour or its channel colour; anything else the plan
 * asked for becomes the text colour). Without an identity the plan is kept as it is.
 */
export function inChannelIdentity(plan: OptionPlan, identity: ChannelIdentity | null | undefined): OptionPlan {
  if (!identity) return plan;
  const allowed = [identity.textFill, identity.accentColor];
  const fill = allowed.find((c) => c.toLowerCase() === plan.fill.toLowerCase()) ?? identity.textFill;
  return {
    ...plan,
    text: identity.textCase === 'upper' ? plan.text.toLocaleUpperCase('vi') : plan.text,
    fill,
    strokeColor: identity.textStroke,
    fontFamily: identity.fontFamily,
  };
}

/** Builds one option document from the uploaded photos (Idea agent, step 1). */
export function buildOptionDocument(label: OptionLabel, sources: SourceImage[], maxWords: number, identity?: ChannelIdentity | null, template?: PlanTemplate | null): DesignDocument {
  const slot = optionSlot(label);
  const style = OPTION_STYLE[slot];
  const backgrounds = sources.filter((s) => s.layerKind === 'background');
  const bg = slot === 'A' ? (backgrounds[1] ?? backgrounds[0]) : slot === 'C' ? (backgrounds[2] ?? backgrounds[0]) : backgrounds[0];
  // Each later round of options takes the next seed wording, so it differs from the round before.
  const round = Math.floor(OPTION_LABELS.indexOf(label) / OPTIONS_PER_ROUND);
  const word = style.words[round % style.words.length] ?? 'Watch';
  const text = word.split(' ').slice(0, Math.max(1, maxWords)).join(' ');
  // With a saved identity the three options alternate between its two colours instead of the seed colours.
  const fill = identity ? (slot === 'B' ? identity.accentColor : identity.textFill) : style.fill;
  return buildDocumentFromPlan(inChannelIdentity({ text, fill, strokeColor: '#000000', isFlipped: style.isFlipped, backgroundId: bg?.id }, identity), sources, template);
}

/** A topic's design template as the builder needs it. */
export type PlanTemplate = { name: string; layout: TemplateLayout };

function photoLayer(source: SourceImage, name: string, transform: ReturnType<typeof T>): Layer {
  return {
    id: uuidv7(),
    kind: 'image',
    name: `${name} · ${stem(source.originalFileName)}`,
    isVisible: true,
    isLocked: false,
    opacity: 1,
    transform,
    provenance: { origin: 'user_photo', sourceImageId: source.id, agentId: 'cutout', note: cutoutNote(source) },
    fileId: source.fileId,
    ...(source.maskFileId ? { maskFileId: source.maskFileId } : {}),
  };
}

/** The photo as large as its slot allows, centred, standing on the slot's bottom edge. */
function inSlot(source: SourceImage, slot: { x: number; y: number; width: number; height: number }): ReturnType<typeof T> {
  const scale = Math.min(slot.width / Math.max(1, source.width), slot.height / Math.max(1, source.height));
  return T(Math.round(slot.x + (slot.width - source.width * scale) / 2), Math.round(slot.y + slot.height - source.height * scale), scale);
}

/**
 * Lays out a plan. Without a template: the fixed layout options always had. With one: the
 * template's slots, its colour band, and its text style when it has its own. Ids that are
 * not this project's photos are ignored.
 */
export function buildDocumentFromPlan(plan: OptionPlan, sources: SourceImage[], template?: PlanTemplate | null): DesignDocument {
  // Null means the plan wants no photo of that kind, so no layer is made for it.
  const pick = (kind: SourceImage['layerKind'], id: string | null | undefined) =>
    id === null ? undefined : (sources.find((s) => s.layerKind === kind && s.id === id) ?? sources.find((s) => s.layerKind === kind));
  const bg = pick('background', plan.backgroundId);
  const layers: Layer[] = [];
  const layout = template?.layout ?? null;
  const text = plan.text;
  const style = { ...plan, ...(layout?.textStyle ?? {}) };
  const fontFamily = style.fontFamily ?? 'Anton';
  const measure = (size: number) => textWidth({ text, fontFamily, fontSize: size, strokeWidth: 8, transform: T(0, 0, 1) });
  // Long words shrink until they fit.
  const slot = layout?.text ?? { x: TEXT_MARGIN, y: 40, width: CANVAS_WIDTH - 2 * TEXT_MARGIN, align: style.isFlipped ? ('right' as const) : ('left' as const), fontSize: BASE_TEXT_SIZE };
  const fontSize = Math.max(48, Math.min(slot.fontSize, Math.floor((slot.fontSize * slot.width) / measure(slot.fontSize))));
  const spare = Math.max(0, slot.width - measure(fontSize));
  const textX = Math.round(slot.x + (slot.align === 'right' ? spare : slot.align === 'center' ? spare / 2 : 0));

  layers.push({
    id: uuidv7(),
    kind: 'text',
    name: `Text · ${text}`,
    isVisible: true,
    isLocked: false,
    opacity: 1,
    transform: T(textX, slot.y, 1),
    provenance: { origin: 'agent', agentId: 'idea' },
    text,
    fontFamily,
    fontSize,
    fill: style.fill,
    strokeColor: style.strokeColor,
    strokeWidth: 8,
    shadow: { color: 'rgba(0,0,0,0.55)', blur: 0, x: 0, y: 8 },
  });

  if (layout?.band) {
    layers.push({
      id: uuidv7(),
      kind: 'shape',
      name: 'Band',
      isVisible: true,
      isLocked: false,
      opacity: layout.band.opacity,
      transform: T(layout.band.x, layout.band.y, 1),
      provenance: { origin: 'agent', agentId: 'idea', note: 'From the topic template' },
      shape: 'rectangle',
      width: layout.band.width,
      height: layout.band.height,
      isFilled: true,
      fill: layout.band.fill,
      strokeColor: '#000000',
      strokeWidth: 0,
    });
  }

  // A template without a slot for a kind of photo places none of that kind.
  const character = layout && !layout.character ? undefined : pick('character', plan.characterId);
  if (character) {
    const scale = 560 / character.height;
    const classic = T(style.isFlipped ? CANVAS_WIDTH - character.width * scale - 40 : 40, CANVAS_HEIGHT - 560, scale);
    layers.push(photoLayer(character, 'Character', layout?.character ? inSlot(character, layout.character) : classic));
  }

  const prop = layout && !layout.prop ? undefined : pick('prop', plan.propId);
  if (prop) {
    const scale = 620 / prop.width;
    const classic = T(style.isFlipped ? 20 : CANVAS_WIDTH - 640, CANVAS_HEIGHT - prop.height * scale + 40, scale);
    layers.push(photoLayer(prop, 'Props', layout?.prop ? inSlot(prop, layout.prop) : classic));
  }

  if (bg) {
    const scale = Math.max(CANVAS_WIDTH / bg.width, CANVAS_HEIGHT / bg.height);
    layers.push({
      id: uuidv7(),
      kind: 'image',
      name: `Background · ${stem(bg.originalFileName)}`,
      isVisible: true,
      isLocked: true,
      opacity: 1,
      transform: T((CANVAS_WIDTH - bg.width * scale) / 2, (CANVAS_HEIGHT - bg.height * scale) / 2, scale),
      provenance: { origin: 'user_photo', sourceImageId: bg.id },
      fileId: bg.fileId,
    });
  }

  // Provenance notes must not be undefined-valued keys in stored JSON.
  for (const layer of layers) {
    if (layer.provenance.note === undefined) delete layer.provenance.note;
    if (layer.kind === 'image' && !layer.provenance.note && layer.provenance.agentId === 'cutout') delete layer.provenance.agentId;
  }
  return { width: CANVAS_WIDTH, height: CANVAS_HEIGHT, layers };
}
