import type { Brief, BriefState } from '@thumbdesk/shared';
import { sha256 } from './hash.js';

/** What the brief agent reads from the user: the video title and the description. */
export function briefRequestHash(project: { description: string; videoTitle: string }): string {
  return sha256(`${project.videoTitle.trim()}\n${project.description.trim()}`);
}

/**
 * Whether the saved brief still matches the request. A brief written before the request was
 * recorded counts as current: there is nothing to compare it with.
 */
export function briefStateOf(project: { description: string; videoTitle: string; brief: Brief | null }): BriefState {
  if (!project.brief) return 'none';
  if (!project.brief.requestHash) return 'current';
  return project.brief.requestHash === briefRequestHash(project) ? 'current' : 'stale';
}

/**
 * What a score depends on in the brief: its content, not when or from what it was written.
 * Two briefs with the same words give the same hash, so rewriting an unchanged brief keeps a score.
 */
export function briefContentHash(brief: Brief | null): string | null {
  if (!brief) return null;
  return sha256(JSON.stringify([brief.emotion.trim(), brief.maxWords, brief.mainColor.trim(), brief.mustHave.map((m) => m.trim()), brief.summary.trim()]));
}
