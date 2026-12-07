import {
  ADJUSTMENT_EXTRA_KEYS,
  AGENT_META,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  DEFAULT_TEXT_LINE_HEIGHT,
  describeChannelIdentity,
  describeGuide,
  describeLayout,
  fadePresetOf,
  textLineBoxes,
  type Benchmark,
  type DesignDocument,
  type Layer,
  type LessonAgentId,
  type TextLayer,
} from '@thumbdesk/shared';
import { renderDocumentPng, resizePng } from '../../../lib/render/render-document.js';
import { readFileBytes } from '../../files/files.service.js';
import { findChannel } from '../../projects/projects.queries.js';
import { orgFontInfos } from '../../org-fonts/org-fonts.service.js';
import { lessonsForAgent } from '../../lessons/lessons.service.js';
import { listIdeaReferences } from '../../projects/projects.service.js';
import { findTemplate } from '../../standards/standards.queries.js';
import type { AgentContext } from '../agent-types.js';
import type { ProviderImage } from '../providers/index.js';
import { imageSize, textWidth } from './design-helpers.js';
import { describeChannelAssets } from '../../channel-assets/channel-assets.service.js';

/**
 * What real agents tell the model: the request, the design as pictures, and the layers as
 * data with ids, so answers can be checked and turned into a patch by code.
 */

/** Phone home-feed size of a thumbnail, used for the readability check. */
export const PHONE_WIDTH = 320;

function bounds(layer: Layer, ctx: AgentContext): { left: number; top: number; width: number; height: number } {
  const t = layer.transform;
  if (layer.kind === 'image') {
    const size = imageSize(layer, ctx.sourceImages, ctx.pictureSizes);
    const width = size.width * Math.abs(t.scaleX);
    // A mirrored photo is anchored at its right edge, so its left edge is one width back.
    return { left: Math.round(t.scaleX < 0 ? t.x - width : t.x), top: Math.round(t.y), width: Math.round(width), height: Math.round(size.height * Math.abs(t.scaleY)) };
  }
  if (layer.kind === 'text') {
    // Each line as tall as its largest words (docs/11).
    const lines = textLineBoxes(layer).height;
    return { left: Math.round(t.x), top: Math.round(t.y), width: Math.round(textWidth(layer)), height: Math.round(lines * layer.fontSize * (layer.lineHeight ?? DEFAULT_TEXT_LINE_HEIGHT) * Math.abs(t.scaleY)) };
  }
  if (layer.kind === 'shape' || layer.kind === 'paint') {
    return { left: Math.round(t.x), top: Math.round(t.y), width: Math.round(layer.width * Math.abs(t.scaleX)), height: Math.round(layer.height * Math.abs(t.scaleY)) };
  }
  if (layer.kind === 'adjustment' && layer.region) {
    return { left: Math.round(layer.region.x), top: Math.round(layer.region.y), width: Math.round(layer.region.width), height: Math.round(layer.region.height) };
  }
  return { left: 0, top: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT };
}

/** The layer list as plain data, top layer first. Rotation is ignored in the bounds. */
export function describeLayers(doc: DesignDocument, ctx: AgentContext): string {
  const groupNames = new Map((doc.groups ?? []).map((g) => [g.id, g.name]));
  const rows = doc.layers.map((layer) => {
    const base = {
      id: layer.id,
      kind: layer.kind,
      name: layer.name,
      isVisible: layer.isVisible,
      isLocked: layer.isLocked,
      opacity: layer.opacity,
      madeBy: layer.provenance.origin,
      box: bounds(layer, ctx),
      rotation: layer.transform.rotation,
      ...(layer.groupId ? { group: groupNames.get(layer.groupId) ?? layer.groupId } : {}),
      ...('blendMode' in layer && layer.blendMode && layer.blendMode !== 'normal' ? { blendMode: layer.blendMode } : {}),
      ...('isClipped' in layer && layer.isClipped ? { clippedToLayerBelow: true } : {}),
      ...('fades' in layer && layer.fades?.length ? { fades: layer.fades.map((f) => { const p = fadePresetOf(f); return p ? `${p.preset} ${Math.round(p.size * 100)}%` : f.kind; }) } : {}),
    };
    if (layer.kind === 'text') {
      return { ...base, text: layer.text, fontFamily: layer.fontFamily, fontSize: layer.fontSize, scale: layer.transform.scaleY, fill: layer.fill, strokeColor: layer.strokeColor, strokeWidth: layer.strokeWidth, align: layer.align ?? 'left', hasHandErasedParts: Boolean(layer.cuts?.length),
        ...(layer.fillGradient ? { fillGradient: layer.fillGradient } : {}),
        ...(layer.styles?.length ? { colouredWords: layer.styles.map((st) => ({ words: layer.text.slice(st.start, st.end), ...(st.fill ? { fill: st.fill } : {}), ...(st.strokeColor ? { strokeColor: st.strokeColor } : {}), ...(st.size ? { size: st.size } : {}) })) } : {}) };
    }
    if (layer.kind === 'adjustment') {
      const extras = Object.fromEntries(ADJUSTMENT_EXTRA_KEYS.flatMap((k) => (layer[k] ? [[k, layer[k]]] : [])));
      return { ...base, brightness: layer.brightness, contrast: layer.contrast, saturation: layer.saturation, hue: layer.hue, ...extras, ...(layer.curves ? { curves: layer.curves } : {}), onlyInBox: Boolean(layer.region) };
    }
    if (layer.kind === 'shape') {
      return { ...base, shape: layer.shape, fill: layer.isFilled ? layer.fill : null, strokeColor: layer.strokeWidth > 0 ? layer.strokeColor : null, strokeWidth: layer.strokeWidth, ...(layer.fillGradient ? { fillGradient: layer.fillGradient } : {}), hasHandErasedParts: Boolean(layer.cuts?.length) };
    }
    if (layer.kind === 'image') return { ...base, scale: layer.transform.scaleX, isCutOut: Boolean(layer.maskFileId), hasHandErasedParts: Boolean(layer.cuts?.length), hasHandRetouchedParts: Boolean(layer.smooths?.length || layer.clones?.length), hasMergedHandEdits: Boolean(layer.editedFileId) };
    if (layer.kind === 'paint') return { ...base, note: 'freehand brush drawing by the user' };
    return base;
  });
  return JSON.stringify(rows, null, 1);
}

/**
 * The lessons the user approved for this channel and topic, for one agent (docs/02 §8).
 * Their ids are noted on the context so the run records which lessons shaped it.
 */
export async function describeLessons(ctx: AgentContext, agentId: LessonAgentId): Promise<string> {
  const lessons = await lessonsForAgent(ctx.tx, ctx.project, agentId);
  if (lessons.length === 0) return '';
  for (const lesson of lessons) ctx.usedLessonIds.add(lesson.id);
  return `Lessons from earlier thumbnails of this channel and topic, approved by the user. Follow them; only the user's request for this thumbnail outranks them:\n${lessons
    .map((l) => `- ${l.text}`)
    .join('\n')}`;
}

/**
 * The design template the user chose for the project, for the agents that change a design
 * after it was laid out: what belongs in each part, so a later change keeps to the template.
 */
async function describeChosenTemplate(ctx: AgentContext): Promise<string> {
  const template = ctx.project.templateId ? await findTemplate(ctx.tx, ctx.project.templateId) : undefined;
  if (!template || template.status !== 'kept') return '';
  const guide = describeGuide(template.guide);
  return `Design template chosen by the user: "${template.name}" (${describeLayout(template.layout)}).${template.note ? ` Used when: ${template.note}` : ''}${guide ? ` What belongs in each part (keep to it): ${guide}` : ''}`;
}

/**
 * Title, request, brief and channel, as the opening of every prompt. With `forAgent`, the
 * approved lessons for that agent follow; scoring agents call it without.
 */
export async function describeProject(ctx: AgentContext, forAgent?: LessonAgentId): Promise<string> {
  const channel = await findChannel(ctx.tx, ctx.project.channelId);
  const brief = ctx.project.brief;
  return [
    `Channel: ${channel?.name ?? 'unknown'}`,
    // The saved identity is the channel's own look; the critic judges "channel_style" against it.
    channel?.identity
      ? `Channel design identity, saved by the user (keep to it; "channel_style" is judged against it): ${describeChannelIdentity(channel.identity, await orgFontInfos(ctx.tx))}.`
      : 'Channel design identity: none saved.',
    // The shelf of logos, the host's photos and props (docs/12 #5): names and kinds only.
    await describeChannelAssets(ctx.tx, ctx.project.channelId, ctx.sourceImages),
    `Video title: ${ctx.project.videoTitle || '(none yet)'}`,
    `The user's request (Vietnamese): ${ctx.project.description || '(empty)'}`,
    brief
      ? `Brief: emotion ${brief.emotion}; at most ${brief.maxWords} words of text; main colour ${brief.mainColor}; must show: ${brief.mustHave.join(', ') || 'nothing specific'}.`
      : 'Brief: not written yet.',
    forAgent && forAgent !== 'brief' && forAgent !== 'idea' ? await describeChosenTemplate(ctx) : '',
    forAgent ? await describeLessons(ctx, forAgent) : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Idea references reach the agents that make the design as words only, never as pictures
 * (docs/02 §7): the user's own note, and what the idea agent read in the picture.
 */
export async function describeIdeaNotes(ctx: AgentContext): Promise<string> {
  const refs = await listIdeaReferences(ctx.tx, ctx.project.id);
  const lines = refs
    .map((r) => {
      const parts = [
        r.learnNote.trim() ? `the user wants to learn: ${r.learnNote.trim()}` : '',
        // A simulated reading was not taken from the picture, so it must not steer the design.
        r.idea && !r.idea.isSimulated
          ? `hook: ${r.idea.hook}; composition: ${r.idea.composition}; text style: ${r.idea.text}; colour: ${r.idea.color}; emotion: ${r.idea.emotion}; to apply to our video: ${r.idea.takeaways.join(' / ')}`
          : '',
      ].filter(Boolean);
      return parts.length > 0 ? `${r.title ? `"${r.title}" — ` : ''}${parts.join('. ')}` : '';
    })
    .filter(Boolean);
  if (lines.length === 0) return refs.length === 0 ? 'Idea references: none.' : 'Idea references: the user added some, but none has a note or a reading yet.';
  return `Idea references (thumbnails of other videos the user chose to learn from, given to you as words only; use the ideas and never copy their pictures, people, logos or exact wording):\n${lines
    .map((line, i) => `${i + 1}. ${line}`)
    .join('\n')}`;
}

export function loadFile(ctx: AgentContext): (fileId: string) => Promise<Buffer> {
  return async (fileId) => (await readFileBytes(ctx.tx, ctx.storage, fileId)).data;
}

/** The design at full size and at phone size, rendered on the server. */
export async function designImages(doc: DesignDocument, ctx: AgentContext, what = 'The current design'): Promise<{ images: ProviderImage[]; full: Buffer }> {
  const full = await renderDocumentPng(doc, loadFile(ctx));
  const phone = await resizePng(full, PHONE_WIDTH);
  return {
    full,
    images: [
      { caption: `${what}, full size (1280 × 720):`, mediaType: 'image/png', data: full },
      { caption: `${what} at phone home-feed size (${PHONE_WIDTH} px wide):`, mediaType: 'image/png', data: phone },
    ],
  };
}

/**
 * Up to `limit` scored reference pictures, best first, with the real results the user entered.
 * The project's idea references are left out unless `withIdeaReferences` is set: only the
 * critic, which judges and does not design, looks at them (they come first, as the bar the
 * user chose). Agents that make the design get idea references as words (describeIdeaNotes).
 */
export async function benchmarkImages(ctx: AgentContext, options: { limit?: number; withIdeaReferences?: boolean } = {}): Promise<ProviderImage[]> {
  const usable = ctx.benchmarks.filter((b) => b.source !== 'idea' || options.withIdeaReferences);
  const rank = (b: Benchmark) => (b.source === 'idea' ? 1000 : 0) + (b.scoreTotal ?? 0);
  const picked = [...usable].sort((a, b) => rank(b) - rank(a)).slice(0, options.limit ?? 4);
  const out: ProviderImage[] = [];
  for (const b of picked) {
    const { row, data } = await readFileBytes(ctx.tx, ctx.storage, b.thumbnailFileId);
    const results = [
      b.metricKind === 'ctr' && b.metricValueBp !== null ? `CTR ${(b.metricValueBp / 100).toFixed(1)}%` : null,
      b.metricKind === 'views_multiple' && b.metricValueBp !== null ? `${(b.metricValueBp / 10000).toFixed(1)}× the channel's usual views` : null,
      b.viewCount !== null ? `${b.viewCount} views` : null,
    ].filter(Boolean);
    const kind = b.source === 'idea' ? 'thumbnail of another video the user chose as the bar to reach' : b.source === 'standard' ? 'topic reference' : b.isSimulated ? 'made-up sample' : b.source === 'tubeiq' ? 'competitor' : 'our channel';
    const mediaType = row.mimeType === 'image/jpeg' || row.mimeType === 'image/webp' ? row.mimeType : 'image/png';
    out.push({ caption: `Reference (${kind}) "${b.label}"${results.length > 0 ? `, ${results.join(', ')}` : ''}:`, mediaType, data });
  }
  return out;
}

/** The user's chat message, when the run came from the Design screen's chat box. */
export function userRequest(input: { request?: unknown }): string {
  return typeof input.request === 'string' && input.request.trim() ? `\nThe user asked for this change (Vietnamese): "${input.request.trim()}"` : '';
}

/**
 * What the critic said about the criteria this agent can fix. The service adds `critique`
 * to the input of a fix run; it is the critic's text, not the user's.
 */
export function criticNotes(input: { critique?: unknown }): string {
  return typeof input.critique === 'string' && input.critique.trim()
    ? `\nThe critic scored the current design. Fix these points first (criterion, score, the critic's reason):\n${input.critique.trim()}`
    : '';
}

export function agentLabel(agentId: keyof typeof AGENT_META, what: string): string {
  return `${AGENT_META[agentId].label} · ${what}`;
}
