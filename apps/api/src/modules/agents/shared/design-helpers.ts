import {
  CANVAS_HEIGHT,
  CUTOUT_NOTES,
  DEFAULT_TEXT_LINE_HEIGHT,
  diacriticClashes,
  CANVAS_WIDTH,
  hasCurves,
  styledLines,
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
export function textWidth(layer: Pick<TextLayer, 'text' | 'fontFamily' | 'fontSize' | 'strokeWidth' | 'transform' | 'styles'>): number {
  const perChar = GLYPH_WIDTH[layer.fontFamily] ?? 0.5;
  // Letters count by their size (docs/11): a word twice as big is twice as wide.
  const longest = Math.max(1, ...styledLines(layer).map(({ runs }) => runs.reduce((sum, r) => sum + r.text.length * r.size, 0)));
  return (longest * perChar * layer.fontSize + (layer.strokeWidth ?? 0) * 2) * Math.abs(layer.transform.scaleX);
}

export function textLayers(doc: DesignDocument): TextLayer[] {
  return doc.layers.filter((l): l is TextLayer => l.kind === 'text');
}

export function mainText(doc: DesignDocument): TextLayer | undefined {
  return textLayers(doc)[0];
}

/** The whole-canvas light and colour layer. Adjustments the user limited to one area are not it. */
/** The whole-picture "light and color" adjustment; not a blur-only layer (see backgroundBlur). */
export function adjustment(doc: DesignDocument): AdjustmentLayer | undefined {
  return doc.layers.find((l): l is AdjustmentLayer => l.kind === 'adjustment' && !l.region && !isBlurOnly(l));
}

/** An adjustment that only blurs what is under it: the soft background behind the person. */
export function isBlurOnly(l: AdjustmentLayer): boolean {
  return (l.blur ?? 0) > 0 && l.brightness === 0 && l.contrast === 0 && l.saturation === 0 && l.hue === 0 && !hasCurves(l.curves);
}

export function backgroundBlur(doc: DesignDocument): AdjustmentLayer | undefined {
  return doc.layers.find((l): l is AdjustmentLayer => l.kind === 'adjustment' && !l.region && isBlurOnly(l));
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

export const T = (x: number, y: number, scale: number) => ({ x, y, scaleX: scale, scaleY: scale, rotation: 0 });

function stem(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '');
}

/** Where the main text sits; the main character stands on the other side. */
export const TEXT_CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export type TextCorner = (typeof TEXT_CORNERS)[number];

/** What an option is made of: the words, their colours and font, which photos, where the text sits. */
export type OptionPlan = {
  text: string;
  fill: string;
  strokeColor: string;
  /** Absent: Anton, the font options have always started with. */
  fontFamily?: string;
  /** Absent: top left. The main character stands on the opposite side (docs/08 #4). */
  textCorner?: TextCorner;
  /** Slanted letters. Absent: upright. */
  italic?: boolean;
  /** Absent or unknown: the first background. An option always has a background. */
  backgroundId?: string;
  /** Null: no character layer. Absent or unknown: the first character photo. */
  characterId?: string | null;
  /** A second person, smaller, beside the first. Absent, null or unknown: none. */
  secondCharacterId?: string | null;
  /** Null: no prop layer. Absent or unknown: the first prop photo. */
  propId?: string | null;
  /** A ready-made graphic (logo, sticker, a screen) from the Graphics zone. Absent, null or unknown: none. */
  graphicId?: string | null;
  /** An arrow from the text to the graphic, else the prop, else the second person. */
  hasArrow?: boolean;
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
  return buildDocumentFromPlan(inChannelIdentity({ text, fill, strokeColor: '#000000', textCorner: style.isFlipped ? 'top-right' : 'top-left', backgroundId: bg?.id }, identity), sources, template);
}

/** A topic's design template as the builder needs it. */
export type PlanTemplate = { name: string; layout: TemplateLayout };

/** A layer showing one of the user's photos (its cut-out when it has one). */
export function photoLayer(source: SourceImage, name: string, transform: ReturnType<typeof T>): Layer {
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

type Box = { x: number; y: number; width: number; height: number };

/** Scale that fits a picture inside a box. */
function fit(source: SourceImage, width: number, height: number): number {
  return Math.min(width / Math.max(1, source.width), height / Math.max(1, source.height));
}

/** Splits text of two or more words onto two lines at the word nearest the middle. */
function twoLines(text: string): string {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 2 || text.includes('\n')) return text;
  const half = text.replace(/\n/g, ' ').length / 2;
  let best = 1;
  let bestGap = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const gap = Math.abs(words.slice(0, i).join(' ').length - half);
    if (gap < bestGap) [best, bestGap] = [i, gap];
  }
  return `${words.slice(0, best).join(' ')}\n${words.slice(best).join(' ')}`;
}

/** An arrow layer from one point to another; the shape points along its width, rotating around its top-left corner. */
function arrowLayer(from: { x: number; y: number }, to: { x: number; y: number }, fill: string): Layer {
  const height = 90;
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const width = Math.max(140, Math.hypot(to.x - from.x, to.y - from.y));
  return {
    id: uuidv7(),
    kind: 'shape',
    name: 'Arrow',
    isVisible: true,
    isLocked: false,
    opacity: 1,
    // The arrow's centre line starts at `from`.
    transform: { x: Math.round(from.x + (height / 2) * Math.sin(angle)), y: Math.round(from.y - (height / 2) * Math.cos(angle)), scaleX: 1, scaleY: 1, rotation: Math.round((angle * 180) / Math.PI) },
    provenance: { origin: 'agent', agentId: 'idea' },
    shape: 'arrow',
    width: Math.round(width),
    height,
    isFilled: true,
    fill,
    strokeColor: '#000000',
    strokeWidth: 6,
  };
}

/**
 * Lays out a plan. Without a template: the text in its corner, the main person on the other
 * side standing on the bottom edge, a second person beside them, the prop and the graphic in
 * the free part of the text's side, and an arrow from the text to what it is about. With a
 * template: the template's slots, its colour band, and its text style when it has its own; a
 * second person, a graphic and an arrow are then left to the user. Ids that are not this
 * project's photos are ignored.
 */
export function buildDocumentFromPlan(plan: OptionPlan, sources: SourceImage[], template?: PlanTemplate | null): DesignDocument {
  // Null means the plan wants no photo of that kind, so no layer is made for it.
  const pick = (kind: SourceImage['layerKind'], id: string | null | undefined) =>
    id === null ? undefined : (sources.find((s) => s.layerKind === kind && s.id === id) ?? sources.find((s) => s.layerKind === kind));
  // Extras are only ever the photo the plan named.
  const exact = (kind: SourceImage['layerKind'], id: string | null | undefined) => (id ? sources.find((s) => s.layerKind === kind && s.id === id) : undefined);
  const bg = pick('background', plan.backgroundId);
  const layers: Layer[] = [];
  const layout = template?.layout ?? null;
  const style = { ...plan, ...(layout?.textStyle ?? {}) };
  const fontFamily = style.fontFamily ?? 'Anton';
  const corner = plan.textCorner ?? 'top-left';
  const isRight = !layout && corner.endsWith('right');
  const isBottom = !layout && corner.startsWith('bottom');
  const isItalic = plan.italic === true;

  // The text keeps to its side (about 60% of the width) so the person on the other side stays clear.
  const slot = layout?.text ?? { x: TEXT_MARGIN, y: 40, width: Math.round(CANVAS_WIDTH * 0.6) - TEXT_MARGIN, align: isRight ? ('right' as const) : ('left' as const), fontSize: BASE_TEXT_SIZE };
  if (!layout && isRight) slot.x = CANVAS_WIDTH - TEXT_MARGIN - slot.width;
  const measure = (text: string, size: number) =>
    textWidth({ text, fontFamily, fontSize: size, strokeWidth: 8, transform: T(0, 0, 1) }) + (isItalic ? size * 0.22 : 0);
  // Long words shrink until they fit; without a template, text that would shrink goes onto two lines when that reads bigger.
  const sizeFor = (text: string) => Math.max(48, Math.min(slot.fontSize, Math.floor((slot.fontSize * slot.width) / measure(text, slot.fontSize))));
  let text = plan.text;
  if (!layout && sizeFor(text) < slot.fontSize && !text.includes('\n')) {
    const split = twoLines(text);
    if (sizeFor(split) >= sizeFor(text) * 1.1) text = split;
  }
  const fontSize = sizeFor(text);
  const lines = text.split('\n').length;
  // Vietnamese marks between two lines (a dot below over a capital's accent) get the room they need.
  const lineHeight = Math.max(DEFAULT_TEXT_LINE_HEIGHT, ...diacriticClashes({ text, fontSize, strokeWidth: 8, strokeColor: style.strokeColor }).map((c) => c.neededLineHeight));
  const textHeight = Math.round(lines * fontSize * lineHeight);
  const textBox: Box = { x: 0, y: isBottom ? CANVAS_HEIGHT - 40 - textHeight : slot.y, width: Math.round(Math.min(slot.width, measure(text, fontSize))), height: textHeight };
  const spare = Math.max(0, slot.width - textBox.width);
  textBox.x = Math.round(slot.x + (slot.align === 'right' ? spare : slot.align === 'center' ? spare / 2 : 0));

  layers.push({
    id: uuidv7(),
    kind: 'text',
    name: `Text · ${text.replace(/\n/g, ' ')}`.slice(0, 120),
    isVisible: true,
    isLocked: false,
    opacity: 1,
    transform: T(textBox.x, textBox.y, 1),
    provenance: { origin: 'agent', agentId: 'idea' },
    text,
    fontFamily,
    fontSize,
    fill: style.fill,
    strokeColor: style.strokeColor,
    strokeWidth: 8,
    shadow: { color: 'rgba(0,0,0,0.55)', blur: 0, x: 0, y: 8 },
    ...(lines > 1 && slot.align !== 'left' ? { align: slot.align } : {}),
    ...(lineHeight > DEFAULT_TEXT_LINE_HEIGHT ? { lineHeight } : {}),
    ...(isItalic ? { italic: true } : {}),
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
  const second = layout ? undefined : exact('character', plan.secondCharacterId);
  const prop = layout && !layout.prop ? undefined : pick('prop', plan.propId);
  const graphic = layout ? undefined : exact('graphic', plan.graphicId);
  const pictures: Array<{ layer: Layer; box: Box }> = [];
  const place = (source: SourceImage, name: string, transform: ReturnType<typeof T>) => {
    const layer = photoLayer(source, name, transform);
    pictures.push({ layer, box: { x: transform.x, y: transform.y, width: source.width * transform.scaleX, height: source.height * transform.scaleY } });
    return layer;
  };

  // The main person on the side away from the text, as tall as most of the frame.
  let characterBox: Box | undefined;
  if (character) {
    const scale = Math.min(600 / Math.max(1, character.height), (CANVAS_WIDTH * 0.45) / Math.max(1, character.width));
    const w = character.width * scale;
    const transform = layout?.character ? inSlot(character, layout.character) : T(Math.round(isRight ? 20 : CANVAS_WIDTH - w - 20), Math.round(CANVAS_HEIGHT - character.height * scale), scale);
    place(character, 'Character', transform);
    characterBox = { x: transform.x, y: transform.y, width: w, height: character.height * scale };
  }
  if (second && second.id !== character?.id) {
    const mainHeight = characterBox?.height ?? 600;
    const scale = Math.min((mainHeight * 0.78) / Math.max(1, second.height), (CANVAS_WIDTH * 0.3) / Math.max(1, second.width));
    const w = second.width * scale;
    // Beside the first person, towards the middle, a little behind them.
    const x = characterBox ? (isRight ? characterBox.x + characterBox.width * 0.8 : characterBox.x - w * 0.8) : isRight ? 20 : CANVAS_WIDTH - w - 20;
    place(second, 'Character 2', T(Math.round(x), Math.round(CANVAS_HEIGHT - second.height * scale), scale));
  }

  // The prop and the graphic share the free half of the text's side: the prop at the outer edge, the graphic towards the middle.
  const freeTop = isBottom ? 30 : textBox.y + textBox.height + 20;
  const freeHeight = (isBottom ? textBox.y - 20 : CANVAS_HEIGHT) - freeTop;
  const sideWidth = CANVAS_WIDTH * 0.55;
  if (prop) {
    if (layout?.prop) place(prop, 'Props', inSlot(prop, layout.prop));
    else {
      const scale = fit(prop, graphic ? sideWidth * 0.5 : sideWidth * 0.75, Math.max(200, freeHeight + (isBottom ? 0 : 40)));
      const w = prop.width * scale;
      const h = prop.height * scale;
      place(prop, 'Props', T(Math.round(isRight ? CANVAS_WIDTH - w - 30 : 30), Math.round(isBottom ? freeTop : CANVAS_HEIGHT - h + 20), scale));
    }
  }
  if (graphic) {
    const scale = fit(graphic, prop ? sideWidth * 0.42 : sideWidth * 0.6, Math.max(180, freeHeight * 0.85));
    const w = graphic.width * scale;
    const h = graphic.height * scale;
    const propBox = pictures.find((p) => p.layer.name.startsWith('Props'))?.box;
    const x = propBox ? (isRight ? propBox.x - w - 20 : propBox.x + propBox.width + 20) : isRight ? CANVAS_WIDTH - w - 40 : 40;
    place(graphic, 'Graphic', T(Math.round(x), Math.round(isBottom ? freeTop : freeTop + Math.max(0, (freeHeight - h) / 2)), scale));
  }

  if (plan.hasArrow && !layout) {
    const target = pictures.find((p) => p.layer.name.startsWith('Graphic')) ?? pictures.find((p) => p.layer.name.startsWith('Props')) ?? pictures.find((p) => p.layer.name.startsWith('Character 2'));
    if (target) {
      const from = { x: textBox.x + textBox.width / 2, y: isBottom ? textBox.y - 20 : textBox.y + textBox.height + 20 };
      const centre = { x: target.box.x + target.box.width / 2, y: target.box.y + target.box.height / 2 };
      // Stop at the edge of the target, not on top of it.
      const reach = Math.hypot(centre.x - from.x, centre.y - from.y) - Math.min(target.box.width, target.box.height) * 0.45;
      const angle = Math.atan2(centre.y - from.y, centre.x - from.x);
      const length = Math.min(420, Math.max(140, reach));
      layers.push(arrowLayer(from, { x: from.x + length * Math.cos(angle), y: from.y + length * Math.sin(angle) }, style.fill));
    }
  }

  // Top first: the graphic over the people, the people over the prop.
  const order = ['Graphic', 'Character ·', 'Character 2', 'Props'];
  for (const prefix of order) for (const p of pictures) if (p.layer.name.startsWith(prefix)) layers.push(p.layer);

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
