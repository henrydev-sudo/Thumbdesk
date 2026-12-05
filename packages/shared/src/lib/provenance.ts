import { AGENT_META } from '../constants.js';
import type { Provenance } from '../schemas/design-document.js';

export type ProvenanceTone = 'photo' | 'user' | 'agent';

export type ProvenanceContext = {
  /** user id → display name */
  userNames: ReadonlyMap<string, string>;
  /** source image id → original file name without extension, e.g. "IMG_2041" */
  sourceNames: ReadonlyMap<string, string>;
  /** When set, the label is written for this user ("you") instead of by name. */
  viewerUserId?: string;
  /** Used for user-made parts when there is no viewer, e.g. in PSD layer names. */
  designerName?: string;
};

function person(userId: string | undefined, ctx: ProvenanceContext): string {
  if (!userId) return 'nobody yet';
  if (ctx.viewerUserId && userId === ctx.viewerUserId) return 'you';
  return ctx.userNames.get(userId) ?? 'a user';
}

/**
 * Human-readable provenance, used in the Layers panel, the PSD layer names and the
 * "Inside the PSD" list. One function so the three never disagree.
 * Examples: "Your photo IMG_2041 · AI cut-out", "AI · approved by Henry", "You · edited by Text agent".
 */
export function provenanceLabel(p: Provenance, ctx: ProvenanceContext): string {
  const parts: string[] = [];
  if (p.origin === 'user_photo') {
    const name = p.sourceImageId ? ctx.sourceNames.get(p.sourceImageId) : undefined;
    parts.push(ctx.viewerUserId ? `Your photo${name ? ` ${name}` : ''}` : `Photo${name ? ` ${name}` : ''}`);
    if (p.note) parts.push(p.note);
  } else if (p.origin === 'user') {
    parts.push(ctx.viewerUserId ? 'You' : (ctx.designerName ?? 'Designer'));
  } else {
    const agent = p.agentId ? AGENT_META[p.agentId].label : 'AI';
    parts.push(p.approvedByUserId ? `AI · approved by ${person(p.approvedByUserId, ctx)}` : `AI · ${agent}`);
    if (p.note) parts.push(p.note);
  }
  for (const editor of p.editedBy ?? []) {
    parts.push(editor === 'user' ? `edited by ${ctx.viewerUserId ? 'you' : (ctx.designerName ?? 'designer')}` : `edited by ${AGENT_META[editor].label}`);
  }
  return parts.join(' · ');
}

export function provenanceTone(p: Provenance): ProvenanceTone {
  return p.origin === 'user_photo' ? 'photo' : p.origin === 'user' ? 'user' : 'agent';
}
