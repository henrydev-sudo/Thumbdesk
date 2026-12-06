import { optionSlot, RUBRIC_V1, type CriterionResult, type MustHaveResult, type DesignDocument, type OptionLabel, type RubricCriterion, type SourceImage } from '@thumbdesk/shared';
import { adjustment, characterLayer, imageSize, mainText } from '../shared/design-helpers.js';

/** Seed scores from the prototype: A 81, B 84, C 72. */
const BASE: Record<'A' | 'B' | 'C', number[]> = {
  A: [16, 16, 12, 13, 8, 7, 5, 4],
  B: [18, 15, 13, 14, 9, 7, 4, 4],
  C: [14, 12, 11, 12, 8, 7, 4, 4],
};

/**
 * Fake critic: the seed scores plus the effect of applied fixes, each with a reason.
 * Scores are kept on rubric v1's scale, then scaled to the max points of the topic's own list.
 * The real critic is a vision model scoring the same rubric (docs/06 phase 5).
 */
export function scoreDocument(label: OptionLabel, doc: DesignDocument, sources: SourceImage[], channelName: string, rubric: RubricCriterion[]): CriterionResult[] {
  // Options of later rounds (D, E, F, …) start from the seed of their place in the round.
  const base = [...BASE[optionSlot(label)]];
  const text = mainText(doc);
  const hasText = Boolean(text?.isVisible && text.text.trim());
  const isBigText = hasText && (text?.fontSize ?? 0) * Math.abs(text?.transform.scaleY ?? 1) >= 150;
  const adj = adjustment(doc);
  const isRecolored = Boolean(adj?.isVisible && adj.hue !== 0);
  const isPunchy = Boolean(adj?.isVisible && adj.contrast >= 15);
  const character = characterLayer(doc);
  const characterHeight = character ? imageSize(character, sources).height * Math.abs(character.transform.scaleY) : 0;
  const hasFace = Boolean(character?.isVisible);
  const isBigFace = hasFace && characterHeight >= 630;

  const reasons: string[] = [];
  // 1 focal point
  if (!hasFace) base[0] = Math.max(0, (base[0] ?? 0) - 6);
  reasons.push(hasFace ? 'Mắt đi thẳng vào khuôn mặt, rồi tới chiếc xe.' : 'Không còn nhân vật, mắt không biết nhìn vào đâu trước.');
  // 2 phone readable
  if (!hasText) base[1] = 4;
  else if (isBigText) base[1] = (base[1] ?? 0) + 3;
  reasons.push(
    !hasText ? 'Không có chữ để đọc.' : isBigText ? `Chữ cỡ ${Math.round(text?.fontSize ?? 0)} đọc được ở cỡ điện thoại.` : 'Chữ chính đọc được; ở cỡ điện thoại chữ hơi nhỏ.',
  );
  // 3 curiosity
  if (!hasText) base[2] = Math.max(0, (base[2] ?? 0) - 5);
  reasons.push(hasText ? 'Ảnh cho thấy khoảnh khắc, tiêu đề nói bối cảnh. Không lặp nhau.' : 'Thiếu chữ nên ảnh và tiêu đề không bổ sung cho nhau.');
  // 4 contrast
  if (isPunchy) base[3] = (base[3] ?? 0) + 1;
  reasons.push(isPunchy ? 'Layer chỉnh màu làm chủ thể tách rõ hơn khỏi nền.' : 'Người và xe tách khỏi nền, nền còn hơi phẳng.');
  // 5 face and emotion
  if (!hasFace) base[4] = 0;
  else if (isBigFace) base[4] = (base[4] ?? 0) + 1;
  reasons.push(!hasFace ? 'Không có khuôn mặt.' : isBigFace ? 'Mặt lớn, biểu cảm ngạc nhiên rõ ở cỡ nhỏ.' : 'Biểu cảm ngạc nhiên rõ, mặt còn hơi nhỏ.');
  // 6 different from competitors
  if (isRecolored) base[5] = (base[5] ?? 0) + 2;
  reasons.push(isRecolored ? 'Color agent đã đổi tông để khác thumbnail đối thủ.' : 'Màu nền trùng với 4 trong 12 thumbnail cùng chủ đề.');
  // 7 channel style
  reasons.push(`Đúng font và kiểu viền chữ của ${channelName}.`);
  // 8 technical
  reasons.push('1280 × 720, dưới 2 MB khi xuất JPG, không bị nhãn thời lượng che.');

  // The topic's own list: a rubric v1 criterion takes its seed score scaled to the topic's max;
  // any other criterion has no seed, so it gets a flat made-up 70% and says so.
  return rubric.map((c) => {
    const i = RUBRIC_V1.findIndex((v1) => v1.id === c.id);
    const v1 = RUBRIC_V1[i];
    if (!v1) return { id: c.id, label: c.label, max: c.max, score: Math.round(c.max * 0.7), reason: 'Điểm giả lập cho tiêu chí riêng của chủ đề, chưa chấm từ thiết kế.', fixAgent: c.fixAgent };
    const onV1 = Math.max(0, Math.min(v1.max, base[i] ?? 0));
    return { id: c.id, label: c.label, max: c.max, score: Math.round((onV1 / v1.max) * c.max), reason: reasons[i] ?? '—', fixAgent: c.fixAgent };
  });
}

/** Folds case and Vietnamese marks so "Mặt" matches "mat". */
function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase();
}

/**
 * Fake must-have check, by rules on the layers (the real critic looks at the picture): a face
 * needs a visible person layer; anything else needs a visible layer or text that names it.
 */
export function simulatedMustHaves(items: readonly string[], doc: DesignDocument, sources: SourceImage[]): MustHaveResult[] {
  const visible = doc.layers.filter((l) => l.isVisible);
  const names = visible.map((l) => fold(l.kind === 'text' ? `${l.name} ${l.text}` : l.name));
  for (const l of visible) {
    const source = l.kind === 'image' && l.provenance.sourceImageId ? sources.find((s) => s.id === l.provenance.sourceImageId) : undefined;
    if (source) names.push(fold(source.originalFileName));
  }
  return items.map((item) => {
    const words = fold(item).split(/\s+/).filter((w) => w.length >= 3);
    const isFace = /mat|face/.test(fold(item));
    const isShown = isFace ? Boolean(characterLayer(doc)?.isVisible) : words.some((w) => names.some((n) => n.includes(w)));
    return { item, isShown, reason: isShown ? 'Giả lập: có layer khớp với điều này.' : 'Giả lập: không thấy layer nào khớp với điều này.' };
  });
}
