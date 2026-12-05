import * as z4 from 'zod/v4';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  CRITERION_IDS,
  MAX_TEMPLATES_PER_ANALYSIS,
  RUBRIC_TOTAL,
  TEXT_FONTS,
  templateLayoutSchema,
  type ProposedCriterion,
  type RubricCriterion,
  type TemplateGuide,
  type TemplateLayout,
} from '@thumbdesk/shared';
import { AgentFailure } from '../agent-types.js';
import { getTextProvider, type ProviderImage } from '../providers/index.js';
import { SYSTEM_BASE } from '../shared/agent-inputs.js';
import { rubricText } from '../shared/rubric-text.js';

/** A standard thumbnail as the agent gets it: the picture and the results the user knows. */
export type AnalysisPicture = {
  referenceId: string;
  label: string;
  channelTitle: string | null;
  viewCount: number | null;
  ctrBp: number | null;
  mediaType: ProviderImage['mediaType'];
  data: Buffer;
};

export type ProposedTemplate = { referenceId: string; name: string; note: string; layout: TemplateLayout; guide: TemplateGuide };

export type StandardProposal = {
  summary: string;
  /** Null when the agent's criteria are the same as the current ones. */
  criteria: ProposedCriterion[] | null;
  templates: ProposedTemplate[];
};

const box = { x: z4.number(), y: z4.number(), width: z4.number(), height: z4.number() };

const answerSchema = z4.object({
  summary: z4.string(),
  criteria: z4.array(z4.object({ id: z4.enum(CRITERION_IDS), max: z4.number(), guidance: z4.string(), high: z4.string(), low: z4.string(), reason: z4.string() })),
  templates: z4.array(
    z4.object({
      picture: z4.number().int(),
      name: z4.string(),
      useWhen: z4.string(),
      text: z4.object({ x: z4.number(), y: z4.number(), width: z4.number(), align: z4.enum(['left', 'center', 'right']), fontSize: z4.number() }),
      character: z4.object(box).nullable(),
      prop: z4.object(box).nullable(),
      band: z4.object({ ...box, fill: z4.string(), opacity: z4.number() }).nullable(),
      textStyle: z4.object({ fontFamily: z4.enum(TEXT_FONTS), fill: z4.string(), strokeColor: z4.string() }).nullable(),
      guide: z4.object({ text: z4.string(), character: z4.string(), prop: z4.string(), background: z4.string() }),
    }),
  ),
});

export type StandardAnswer = z4.infer<typeof answerSchema>;

const HEX = /^#[0-9a-fA-F]{6}$/;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)));
const cut = (text: string, max: number) => text.trim().replace(/\s+/g, ' ').slice(0, max).trim();

/**
 * Whole numbers that keep the agent's proportions and add up to exactly 100 (largest
 * remainders get the leftover points), so the proposal can be saved as it is.
 */
export function pointsTo100(maxes: number[]): number[] {
  const safe = maxes.map((m) => (Number.isFinite(m) && m > 0 ? m : 0));
  const sum = safe.reduce((a, b) => a + b, 0);
  if (sum === 0) return safe.map((_, i) => Math.floor(RUBRIC_TOTAL / safe.length) + (i < RUBRIC_TOTAL % safe.length ? 1 : 0));
  const exact = safe.map((m) => (m * RUBRIC_TOTAL) / sum);
  const out = exact.map(Math.floor);
  const order = exact.map((e, i) => ({ i, rest: e - Math.floor(e) })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (let k = 0, left = RUBRIC_TOTAL - out.reduce((a, b) => a + b, 0); k < left; k++) {
    const slot = order[k % order.length];
    if (slot) out[slot.i] = (out[slot.i] ?? 0) + 1;
  }
  return out;
}

function fitBox(b: { x: number; y: number; width: number; height: number }): { x: number; y: number; width: number; height: number } {
  const width = clamp(b.width, 40, CANVAS_WIDTH);
  const height = clamp(b.height, 40, CANVAS_HEIGHT);
  return { x: clamp(b.x, 0, CANVAS_WIDTH - width), y: clamp(b.y, 0, CANVAS_HEIGHT - height), width, height };
}

/** Code checks every value the model returned: nothing reaches the user that could not be saved. */
export function checkStandardAnswer(answer: StandardAnswer, current: RubricCriterion[], pictures: Array<{ referenceId: string }>, takenNames: string[]): StandardProposal {
  const byId = new Map(answer.criteria.map((c) => [c.id, c]));
  if (current.some((c) => !byId.has(c.id))) throw new AgentFailure('Research agent trả lời thiếu tiêu chí. Bạn chạy lại.');
  const points = pointsTo100(current.map((c) => byId.get(c.id)?.max ?? 0));
  const criteria: ProposedCriterion[] = current.map((c, i) => {
    const a = byId.get(c.id);
    return {
      id: c.id,
      max: points[i] ?? 0,
      guidance: cut(a?.guidance ?? '', 600) || c.guidance,
      high: cut(a?.high ?? '', 400) || c.high,
      low: cut(a?.low ?? '', 400) || c.low,
      reason: cut(a?.reason ?? '', 300),
    };
  });
  const isUnchanged = criteria.every((c, i) => {
    const now = current[i];
    return now && c.max === now.max && c.guidance === now.guidance && c.high === now.high && c.low === now.low;
  });

  const taken = new Set(takenNames.map((n) => n.trim().toLowerCase()));
  const templates: ProposedTemplate[] = [];
  for (const t of answer.templates) {
    if (templates.length >= MAX_TEMPLATES_PER_ANALYSIS) break;
    const picture = pictures[t.picture];
    const name = cut(t.name, 60);
    if (!picture || !name || taken.has(name.toLowerCase())) continue;
    const width = clamp(t.text.width, 120, CANVAS_WIDTH);
    const layout = templateLayoutSchema.safeParse({
      text: { x: clamp(t.text.x, 0, CANVAS_WIDTH - width), y: clamp(t.text.y, 0, CANVAS_HEIGHT - 48), width, align: t.text.align, fontSize: clamp(t.text.fontSize, 48, 240) },
      character: t.character ? fitBox(t.character) : null,
      prop: t.prop ? fitBox(t.prop) : null,
      band: t.band && HEX.test(t.band.fill) ? { ...fitBox(t.band), fill: t.band.fill.toLowerCase(), opacity: Math.min(1, Math.max(0.05, t.band.opacity)) } : null,
      textStyle: t.textStyle && HEX.test(t.textStyle.fill) && HEX.test(t.textStyle.strokeColor) ? { fontFamily: t.textStyle.fontFamily, fill: t.textStyle.fill.toLowerCase(), strokeColor: t.textStyle.strokeColor.toLowerCase() } : null,
    });
    if (!layout.success) continue;
    taken.add(name.toLowerCase());
    templates.push({
      referenceId: picture.referenceId,
      name,
      note: cut(t.useWhen, 300),
      layout: layout.data,
      guide: { text: cut(t.guide.text, 240), character: cut(t.guide.character, 240), prop: cut(t.guide.prop, 240), background: cut(t.guide.background, 240) },
    });
  }
  return { summary: cut(answer.summary, 500), criteria: isUnchanged ? null : criteria, templates };
}

function results(p: AnalysisPicture): string {
  const parts = [p.channelTitle ? `channel ${p.channelTitle}` : '', p.viewCount !== null ? `${p.viewCount.toLocaleString('en-US')} views` : '', p.ctrBp !== null ? `CTR ${(p.ctrBp / 100).toFixed(1)}%` : ''].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'no numbers given';
}

/**
 * The research agent reads the thumbnails the user set as the standard of a topic, together
 * with the results the user knows, and proposes the topic's criteria and design templates.
 * Unlike scoring, it is told the numbers: which pictures worked is the point here. It returns
 * a proposal only; the user keeps or discards the criteria and each template.
 */
export async function analyzeStandardThumbnails(input: {
  topic: { name: string; description: string };
  criteria: RubricCriterion[];
  pictures: AnalysisPicture[];
  /** Names of templates the topic already has or that already wait for a decision. */
  takenTemplateNames: string[];
}): Promise<StandardProposal> {
  const { topic, criteria, pictures } = input;
  const answer = await getTextProvider().generate({
    purpose: 'research.analyze',
    system: `${SYSTEM_BASE}\nYou are the research agent. You study the thumbnails a user chose as the standard for one topic of videos, with the results they know, and you propose how thumbnails of this topic should be scored and laid out.`,
    images: pictures.map((p, i) => ({ caption: `Picture ${i}:`, mediaType: p.mediaType, data: p.data })),
    prompt: `Topic: "${topic.name}"${topic.description ? `. ${topic.description}` : ''}
The user set ${pictures.length === 1 ? 'this thumbnail' : `these ${pictures.length} thumbnails`} as the standard for the topic. What the user knows about ${pictures.length === 1 ? 'it' : 'each'}:
${pictures.map((p, i) => `- Picture ${i}: "${p.label}", ${results(p)}`).join('\n')}
Pictures with stronger results deserve more weight. Without numbers, treat the pictures as equally good.

PART 1, scoring criteria. ThumbDesk scores every design on the same 8 criteria. A topic sets each criterion's max points (whole numbers, total exactly ${RUBRIC_TOTAL}) and its wording. The topic's criteria now:
${rubricText(criteria)}

Propose the criteria for this topic from what these thumbnails actually do. For every criterion return:
- max: more points for what these thumbnails rely on, fewer for what they do without. Move a number only when the pictures give a reason.
- guidance: what to look at, for this topic.
- high: what earns full points. Concrete and checkable: shares of the frame, number of words, named kinds of colour, where things sit.
- low: what loses the points.
- reason: one sentence on what in the pictures led to this.
All four texts in Vietnamese. Describe qualities, never the pictures' own wording, faces, logos or brands: the criteria must fit the user's own future thumbnails. For "channel_style" keep the wording about the user's own channel look, because these pictures may come from other channels. Return all 8 criteria, each exactly once.

PART 2, design templates. A template is an arrangement on the ${CANVAS_WIDTH} × ${CANVAS_HEIGHT} canvas that the app lays future designs out on. Read at most ${MAX_TEMPLATES_PER_ANALYSIS} clearly different arrangements from the pictures, at most one per picture, and skip a picture whose arrangement repeats another. Treat each picture as stretched to ${CANVAS_WIDTH} × ${CANVAS_HEIGHT} and measure in those units; a box is the x and y of its top-left corner, then width and height. For each template:
- picture: the index of the picture it is read from.
- name: a short English name of the arrangement, such as "Big face right, words left".
- useWhen: one Vietnamese sentence on which kind of video or message the arrangement suits.
- text: the box of the main words (x, y, width), align (left, center or right inside that width) and fontSize (the height of one line of capitals, 48 to 240).
- character: the box of the main person, or null when there is none.
- prop: the box of the main object, or null.
- band: a flat colour block behind the words (box, fill as #RRGGBB, opacity 0 to 1), or null when the words sit on the picture itself.
- textStyle: fontFamily closest to the lettering (Anton: condensed heavy display; Inter: plain sans; JetBrains Mono: monospace), fill and strokeColor as #RRGGBB; null when the picture has no words.
- guide: four Vietnamese sentences that say what belongs in each part, so that a designer who never saw the picture builds the same kind of thumbnail. text: how many words, what kind of message, letter case and colour. character: who, which expression, how much of the frame, where they look. prop: what kind of object and how it is shown. background: what kind of scene, light or dark, how busy. Write "Không dùng." for a part the arrangement leaves out. Do not say left or right in the guide: the boxes hold the positions, and the user may mirror the template.
A template copies the arrangement only. Never put the picture's own words, names or brands into name, useWhen or guide.${input.takenTemplateNames.length > 0 ? `\nThe topic already has these templates; do not propose them again or reuse a name: ${input.takenTemplateNames.map((n) => `"${n}"`).join(', ')}.` : ''}

summary: one or two Vietnamese sentences for the user on what ${pictures.length === 1 ? 'this thumbnail does' : 'these thumbnails have in common'}.`,
    schema: answerSchema,
    effort: 'medium',
  });
  return checkStandardAnswer(answer, criteria, pictures, input.takenTemplateNames);
}
