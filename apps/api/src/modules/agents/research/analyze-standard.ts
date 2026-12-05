import * as z4 from 'zod/v4';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  CRITERION_LABEL_MAX,
  CUSTOM_CRITERION_PREFIX,
  FIX_AGENT_IDS,
  MAX_CRITERIA,
  MAX_TEMPLATES_PER_ANALYSIS,
  MIN_CRITERIA,
  READY_MADE_CRITERIA,
  RUBRIC_TOTAL,
  TEXT_FONTS,
  findReadyMadeCriterion,
  pointsTo100,
  templateLayoutSchema,
  uuidv7,
  type ProposedCriterion,
  type RemovedCriterion,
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
  /** Criteria of the current list the proposal leaves out. Empty when `criteria` is null. */
  removedCriteria: RemovedCriterion[];
  templates: ProposedTemplate[];
};

const box = { x: z4.number(), y: z4.number(), width: z4.number(), height: z4.number() };

const answerSchema = z4.object({
  summary: z4.string(),
  criteria: z4.array(
    z4.object({
      /** A current criterion's id, a ready-made id, or anything else for a criterion written for this topic. */
      id: z4.string(),
      label: z4.string(),
      max: z4.number(),
      guidance: z4.string(),
      high: z4.string(),
      low: z4.string(),
      reason: z4.string(),
      fixAgent: z4.enum([...FIX_AGENT_IDS, 'none']),
    }),
  ),
  removed: z4.array(z4.object({ id: z4.string(), reason: z4.string() })),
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

function fitBox(b: { x: number; y: number; width: number; height: number }): { x: number; y: number; width: number; height: number } {
  const width = clamp(b.width, 40, CANVAS_WIDTH);
  const height = clamp(b.height, 40, CANVAS_HEIGHT);
  return { x: clamp(b.x, 0, CANVAS_WIDTH - width), y: clamp(b.y, 0, CANVAS_HEIGHT - height), width, height };
}

/** Code checks every value the model returned: nothing reaches the user that could not be saved. */
export function checkStandardAnswer(answer: StandardAnswer, current: RubricCriterion[], pictures: Array<{ referenceId: string }>, takenNames: string[]): StandardProposal {
  const byId = new Map<string, StandardAnswer['criteria'][number]>();
  for (const c of answer.criteria) if (!byId.has(c.id)) byId.set(c.id, c);
  const dropReason = new Map(answer.removed.map((r) => [r.id, r.reason]));

  // The current criteria keep their id, name and fix agent; the agent moves points and wording, or drops one with a reason.
  const kept: Array<Omit<ProposedCriterion, 'max'> & { points: number }> = [];
  const removedCriteria: RemovedCriterion[] = [];
  for (const c of current) {
    const a = byId.get(c.id);
    if (a) {
      kept.push({ id: c.id, label: c.label, points: a.max, guidance: cut(a.guidance, 600) || c.guidance, high: cut(a.high, 400) || c.high, low: cut(a.low, 400) || c.low, fixAgent: c.fixAgent, reason: cut(a.reason, 300) });
    } else if (dropReason.has(c.id)) {
      removedCriteria.push({ id: c.id, label: c.label, reason: cut(dropReason.get(c.id) ?? '', 300) });
    } else {
      throw new AgentFailure('Research agent trả lời thiếu tiêu chí. Bạn chạy lại.');
    }
  }
  // New ones: a ready-made criterion by its id, or one written for this topic, which needs a name and wording of its own.
  const labels = new Set(kept.map((c) => c.label.toLowerCase()));
  for (const [answerId, a] of byId) {
    if (kept.length >= MAX_CRITERIA) break;
    if (current.some((c) => c.id === answerId)) continue;
    const ready = findReadyMadeCriterion(answerId);
    const label = ready ? ready.label : cut(a.label, CRITERION_LABEL_MAX);
    const guidance = cut(a.guidance, 600) || (ready?.guidance ?? '');
    if (!label || !guidance || labels.has(label.toLowerCase())) continue;
    labels.add(label.toLowerCase());
    kept.push({
      id: ready ? ready.id : `${CUSTOM_CRITERION_PREFIX}${uuidv7().replace(/-/g, '').slice(-12)}`,
      label,
      points: a.max,
      guidance,
      high: cut(a.high, 400) || (ready?.high ?? ''),
      low: cut(a.low, 400) || (ready?.low ?? ''),
      fixAgent: ready ? ready.fixAgent : a.fixAgent === 'none' ? null : a.fixAgent,
      reason: cut(a.reason, 300),
    });
  }
  if (kept.length < MIN_CRITERIA) throw new AgentFailure(`Research agent đề xuất ít hơn ${MIN_CRITERIA} tiêu chí. Bạn chạy lại.`);
  const points = pointsTo100(kept.map((c) => c.points));
  const criteria: ProposedCriterion[] = kept.map(({ points: _points, ...c }, i) => ({ ...c, max: points[i] ?? 1 }));
  const isUnchanged =
    criteria.length === current.length &&
    criteria.every((c, i) => {
      const now = current[i];
      return now && c.id === now.id && c.max === now.max && c.guidance === now.guidance && c.high === now.high && c.low === now.low;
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
  return { summary: cut(answer.summary, 500), criteria: isUnchanged ? null : criteria, removedCriteria: isUnchanged ? [] : removedCriteria, templates };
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
  const readyToAdd = READY_MADE_CRITERIA.filter((r) => !criteria.some((c) => c.id === r.id));
  const answer = await getTextProvider().generate({
    purpose: 'research.analyze',
    system: `${SYSTEM_BASE}\nYou are the research agent. You study the thumbnails a user chose as the standard for one topic of videos, with the results they know, and you propose how thumbnails of this topic should be scored and laid out.`,
    images: pictures.map((p, i) => ({ caption: `Picture ${i}:`, mediaType: p.mediaType, data: p.data })),
    prompt: `Topic: "${topic.name}"${topic.description ? `. ${topic.description}` : ''}
The user set ${pictures.length === 1 ? 'this thumbnail' : `these ${pictures.length} thumbnails`} as the standard for the topic. What the user knows about ${pictures.length === 1 ? 'it' : 'each'}:
${pictures.map((p, i) => `- Picture ${i}: "${p.label}", ${results(p)}`).join('\n')}
Pictures with stronger results deserve more weight. Without numbers, treat the pictures as equally good.

PART 1, scoring criteria. ThumbDesk scores every design of a topic on the topic's own list of criteria: ${MIN_CRITERIA} to ${MAX_CRITERIA} of them, each with max points (whole numbers, at least 1, total exactly ${RUBRIC_TOTAL}) and its wording. The topic's criteria now:
${rubricText(criteria)}

Propose the list for this topic from what these thumbnails actually do. Kinds of content differ, so the list may change, but only when the pictures give a clear reason; most topics keep their list and move points and wording.
- To keep a criterion, return it under its id. Its name stays as it is.
- To drop a criterion these thumbnails clearly do without (for example a face criterion when no picture shows a person), leave it out of "criteria" and name it in "removed" with one Vietnamese sentence on why.
- To add a ready-made criterion, return it under its id${readyToAdd.length > 0 ? `:\n${readyToAdd.map((c) => `  - ${c.id}: ${c.label}. ${c.guidance}`).join('\n')}` : ' (none is left to add).'}
- To add a criterion of your own, when these thumbnails rely on something none of the above covers, use id "new_1", "new_2" and so on, and give it a label: a short English name of at most ${CRITERION_LABEL_MAX} characters, in the style of the names above.
For every criterion you return:
- label: the name. Used only for a criterion of your own; repeat the current name otherwise.
- max: more points for what these thumbnails rely on, fewer for what they do without. Move a number only when the pictures give a reason.
- guidance: what to look at, for this topic.
- high: what earns full points. Concrete and checkable: shares of the frame, number of words, named kinds of colour, where things sit.
- low: what loses the points.
- reason: one sentence on what in the pictures led to this.
- fixAgent: for a criterion of your own, the agent that can repair a weak score: layout (positions and sizes of the parts), text (the words and their lettering), color (colour grade and contrast), retouch (the person's cutout and face), or none when only a different idea or photo would help. Repeat "none" otherwise.
guidance, high, low and reason in Vietnamese. Describe qualities, never the pictures' own wording, faces, logos or brands: the criteria must fit the user's own future thumbnails.${criteria.some((c) => c.id === 'channel_style') ? ' For "channel_style" keep the wording about the user\'s own channel look, because these pictures may come from other channels.' : ''} Return each criterion at most once, and every current criterion either in "criteria" or in "removed".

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
