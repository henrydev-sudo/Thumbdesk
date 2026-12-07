import { BUILT_IN_FONTS, CANVAS_HEIGHT, CANVAS_WIDTH, CLASSIC_LAYOUT, fontFamilySchema, isBuiltInFont, type DesignDocument, type ImageLayer, type LayerKind, type TemplateLayout } from '@thumbdesk/shared';

const HEX = /^#[0-9a-fA-F]{6}$/;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Rough average glyph width, as a share of the font size (the same estimate the idea agent lays text out with). */
const glyphWidth = (fontFamily: string) => (isBuiltInFont(fontFamily) ? BUILT_IN_FONTS[fontFamily].glyphWidth : 0.5);

type Photo = { fileId: string; layerKind: LayerKind; width: number; height: number };

/**
 * The layout of a design, to reuse as a template: where its first text layer, its character
 * photo, its prop photo and its first filled rectangle sit, and the text's style. Only
 * positions and style are taken; no photo and no wording goes into the template.
 */
export function layoutFromDocument(doc: DesignDocument, photos: Photo[]): TemplateLayout {
  const top = doc.layers.filter((l) => l.isVisible);
  const slotOf = (kind: Photo['layerKind']) => {
    const layer = top.find((l): l is ImageLayer => l.kind === 'image' && photos.some((p) => p.layerKind === kind && p.fileId === l.fileId));
    const photo = layer ? photos.find((p) => p.fileId === layer.fileId) : undefined;
    if (!layer || !photo) return null;
    const width = photo.width * Math.abs(layer.transform.scaleX);
    const height = photo.height * Math.abs(layer.transform.scaleY);
    return {
      x: Math.round(clamp(layer.transform.x, -CANVAS_WIDTH, CANVAS_WIDTH * 2)),
      y: Math.round(clamp(layer.transform.y, -CANVAS_HEIGHT, CANVAS_HEIGHT * 2)),
      width: Math.round(clamp(width, 40, CANVAS_WIDTH * 2)),
      height: Math.round(clamp(height, 40, CANVAS_HEIGHT * 2)),
    };
  };

  const text = top.find((l) => l.kind === 'text');
  const band = top.find((l) => l.kind === 'shape' && l.shape === 'rectangle' && l.isFilled && HEX.test(l.fill));
  let textSlot = CLASSIC_LAYOUT.text;
  let textStyle: TemplateLayout['textStyle'] = null;
  if (text && text.kind === 'text') {
    const size = text.fontSize * Math.abs(text.transform.scaleY);
    const longest = Math.max(1, ...text.text.split('\n').map((line) => line.length));
    const drawn = longest * glyphWidth(text.fontFamily) * text.fontSize * Math.abs(text.transform.scaleX);
    const x = clamp(text.transform.x, 0, CANVAS_WIDTH - 120);
    const centre = x + drawn / 2;
    // Text that sits in the middle or on the right keeps that side when the words change.
    const align = Math.abs(centre - CANVAS_WIDTH / 2) < 80 ? 'center' : centre > CANVAS_WIDTH * 0.6 ? 'right' : 'left';
    const width = align === 'left' ? CANVAS_WIDTH - x - 56 : align === 'right' ? x + drawn - 56 : CANVAS_WIDTH - 2 * Math.min(x, 90);
    const left = align === 'left' ? x : align === 'right' ? 56 : Math.min(x, 90);
    textSlot = {
      x: Math.round(clamp(left, 0, CANVAS_WIDTH - 120)),
      y: Math.round(clamp(text.transform.y, 0, CANVAS_HEIGHT - 48)),
      width: Math.round(clamp(width, 120, CANVAS_WIDTH)),
      align,
      fontSize: Math.round(clamp(size, 48, 240)),
    };
    // A bundled font or the organisation's uploaded font (the design's fonts were checked when they were set).
    const font = fontFamilySchema.safeParse(text.fontFamily);
    if (font.success && HEX.test(text.fill)) {
      textStyle = { fontFamily: font.data, fill: text.fill.toUpperCase(), strokeColor: text.strokeColor && HEX.test(text.strokeColor) ? text.strokeColor.toUpperCase() : '#000000' };
    }
  }

  return {
    text: textSlot,
    character: slotOf('character'),
    prop: slotOf('prop'),
    band:
      band && band.kind === 'shape'
        ? {
            x: Math.round(clamp(band.transform.x, -CANVAS_WIDTH, CANVAS_WIDTH * 2)),
            y: Math.round(clamp(band.transform.y, -CANVAS_HEIGHT, CANVAS_HEIGHT * 2)),
            width: Math.round(clamp(band.width * Math.abs(band.transform.scaleX), 40, CANVAS_WIDTH * 2)),
            height: Math.round(clamp(band.height * Math.abs(band.transform.scaleY), 40, CANVAS_HEIGHT * 2)),
            fill: band.fill.toUpperCase(),
            opacity: clamp(band.opacity, 0.05, 1),
          }
        : null,
    textStyle,
  };
}
