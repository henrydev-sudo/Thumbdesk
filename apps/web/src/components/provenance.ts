import { AGENT_META, type DesignEvent, type ProvenanceTone, type User } from '@thumbdesk/shared';
import type { Tone } from './ui/status';

/** Dot colours for provenance (docs/05): your photo blue, you white, AI pink. Always paired with a text label. */
export const TONE: Record<ProvenanceTone, Tone> = { photo: 'info', user: 'neutral', agent: 'accent' };

/** Who made a history step, written for the viewer. An agent step is never shown as the person's. */
export function eventWho(e: DesignEvent, meId: string, users: User[]): string {
  const name = (id: string | null) => (id === meId ? 'you' : (users.find((u) => u.id === id)?.name ?? 'a user'));
  if (e.actorType === 'agent') {
    const agent = e.agentId ? AGENT_META[e.agentId].label : 'AI agent';
    return e.approvedBy ? `${agent} · kept by ${name(e.approvedBy)}` : agent;
  }
  const who = name(e.actorUserId);
  return who === 'you' ? 'You' : who;
}
