import { CANVAS_WIDTH, TEMPLATE_STARTER_KEYS } from '../constants.js';
import type { TemplateGuide, TemplateLayout } from '../schemas/api.js';

export type TemplateStarterKey = (typeof TEMPLATE_STARTER_KEYS)[number];

/** The layout options were always built on, before templates: text at the top left, person left, prop right. */
export const CLASSIC_LAYOUT: TemplateLayout = {
  text: { x: 56, y: 40, width: 1168, align: 'left', fontSize: 128 },
  character: { x: 40, y: 160, width: 520, height: 560 },
  prop: { x: 640, y: 300, width: 620, height: 460 },
  band: null,
  textStyle: null,
};

/**
 * Layouts a topic can start a template from. They are common thumbnail arrangements, not
 * copies of anyone's design; the user renames, mirrors and restyles them per topic.
 */
export const TEMPLATE_STARTERS: Record<TemplateStarterKey, { name: string; note: string; layout: TemplateLayout }> = {
  classic: { name: 'Person left, object right', note: 'Người bên trái, đồ vật bên phải, chữ lớn phía trên.', layout: CLASSIC_LAYOUT },
  big_face: {
    name: 'Big face',
    note: 'Một khuôn mặt thật lớn bên phải, chữ xếp bên trái. Dùng khi cảm xúc là điều đáng xem.',
    layout: {
      text: { x: 56, y: 150, width: 600, align: 'left', fontSize: 150 },
      character: { x: 620, y: 20, width: 660, height: 700 },
      prop: null,
      band: null,
      textStyle: null,
    },
  },
  object_hero: {
    name: 'Object in the middle',
    note: 'Đồ vật lớn ở giữa, chữ căn giữa phía trên. Dùng khi sản phẩm hoặc chiếc xe là nhân vật chính.',
    layout: {
      text: { x: 90, y: 36, width: 1100, align: 'center', fontSize: 120 },
      character: null,
      prop: { x: 240, y: 200, width: 800, height: 500 },
      band: null,
      textStyle: null,
    },
  },
  text_band: {
    name: 'Text on a bottom band',
    note: 'Dải màu tối ở đáy cho chữ luôn đọc được, người đứng giữa. Dùng khi ảnh nền nhiều chi tiết.',
    layout: {
      text: { x: 56, y: 556, width: 1010, align: 'left', fontSize: 110 },
      character: { x: 380, y: 30, width: 520, height: 520 },
      prop: null,
      band: { x: 0, y: 530, width: 1280, height: 190, fill: '#000000', opacity: 0.78 },
      textStyle: null,
    },
  },
  split: {
    name: 'Two sides',
    note: 'Hai nửa đối nhau: đồ vật bên trái, người bên phải, chữ căn giữa phía trên. Dùng cho trước và sau, hoặc so sánh.',
    layout: {
      text: { x: 140, y: 30, width: 1000, align: 'center', fontSize: 110 },
      character: { x: 690, y: 190, width: 540, height: 530 },
      prop: { x: 50, y: 230, width: 560, height: 470 },
      band: null,
      textStyle: null,
    },
  },
  text_only: {
    name: 'Words first',
    note: 'Chỉ có chữ thật lớn trên nền được làm tối. Dùng khi câu chữ là thứ gây tò mò.',
    layout: {
      text: { x: 90, y: 250, width: 1100, align: 'center', fontSize: 190 },
      character: null,
      prop: null,
      band: { x: 0, y: 0, width: 1280, height: 720, fill: '#000000', opacity: 0.45 },
      textStyle: null,
    },
  },
};

/** The layout with left and right swapped. */
export function mirrorLayout(layout: TemplateLayout): TemplateLayout {
  const flip = <T extends { x: number; width: number }>(box: T): T => ({ ...box, x: CANVAS_WIDTH - box.x - box.width });
  return {
    ...layout,
    text: { ...flip(layout.text), align: layout.text.align === 'left' ? 'right' : layout.text.align === 'right' ? 'left' : 'center' },
    character: layout.character ? flip(layout.character) : null,
    prop: layout.prop ? flip(layout.prop) : null,
    band: layout.band ? flip(layout.band) : null,
  };
}

/** The layout in words, as the idea agent reads it when it picks a template. */
export function describeLayout(layout: TemplateLayout): string {
  const side = (box: { x: number; width: number }) => {
    const centre = box.x + box.width / 2;
    return centre < CANVAS_WIDTH * 0.4 ? 'left' : centre > CANVAS_WIDTH * 0.6 ? 'right' : 'centre';
  };
  return [
    `text ${layout.text.y < 240 ? 'at the top' : layout.text.y > 440 ? 'at the bottom' : 'in the middle'}, ${layout.text.align}-aligned`,
    layout.character ? `person on the ${side(layout.character)}` : 'no person',
    layout.prop ? `object on the ${side(layout.prop)}` : 'no object',
    layout.band ? 'colour band behind the text' : '',
  ]
    .filter(Boolean)
    .join('; ');
}

/** The parts of a template guide in reading order, with the label each has on screen. */
export const TEMPLATE_GUIDE_PARTS = [
  { key: 'text', label: 'Words' },
  { key: 'character', label: 'Person' },
  { key: 'prop', label: 'Object' },
  { key: 'background', label: 'Background' },
] as const satisfies ReadonlyArray<{ key: keyof TemplateGuide; label: string }>;

/** The guide in words for an agent; empty when the template has none. */
export function describeGuide(guide: TemplateGuide | null): string {
  if (!guide) return '';
  return TEMPLATE_GUIDE_PARTS.filter((p) => guide[p.key].trim())
    .map((p) => `${p.label}: ${guide[p.key].trim()}`)
    .join(' ');
}
