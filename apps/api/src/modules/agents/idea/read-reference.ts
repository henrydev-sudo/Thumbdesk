import { z } from 'zod';
import * as z4 from 'zod/v4';
import { ideaReferenceLabel, type ReferenceIdea } from '@thumbdesk/shared';
import { readFileBytes } from '../../files/files.service.js';
import { findIdeaReference, updateIdeaReferenceIdea, type IdeaReferenceRow } from '../../resources/resources.queries.js';
import { AgentFailure, type AgentContext, type AgentOutcome } from '../agent-types.js';
import { getTextProvider } from '../providers/index.js';
import { describeProject, SYSTEM_BASE } from '../shared/agent-inputs.js';

/** Input of a run that reads one idea reference instead of making options. */
const readInputSchema = z.object({ mode: z.literal('learn'), ideaReferenceId: z.string().uuid() });

/** The reference id when the run is a "read this reference" run; null for the agent's other work. */
export function readReferenceId(input: unknown): string | null {
  const parsed = readInputSchema.safeParse(input);
  return parsed.success ? parsed.data.ideaReferenceId : null;
}

export async function requireReference(ctx: AgentContext, ideaReferenceId: string): Promise<IdeaReferenceRow> {
  const row = await findIdeaReference(ctx.tx, ideaReferenceId);
  if (!row || row.projectId !== ctx.project.id) throw new AgentFailure('Mẫu này không còn trong danh sách. Bạn chọn mẫu khác.');
  return row;
}

const ideaAnswer = z4.object({
  hook: z4.string(),
  composition: z4.string(),
  text: z4.string(),
  color: z4.string(),
  emotion: z4.string(),
  takeaways: z4.array(z4.string()),
});

export type ReadIdea = Omit<ReferenceIdea, 'isSimulated' | 'readAt'>;

const short = (value: string) => value.trim().slice(0, 400);

/**
 * A vision model looks at the reference and writes down the ideas that make it work. This
 * is the only place a design-side agent sees the picture; what goes on to the team is text.
 */
export async function readIdeaWithModel(ctx: AgentContext, reference: IdeaReferenceRow): Promise<ReadIdea> {
  const { row, data } = await readFileBytes(ctx.tx, ctx.storage, reference.fileId);
  const mediaType = row.mimeType === 'image/jpeg' || row.mimeType === 'image/webp' ? row.mimeType : 'image/png';
  const about = [
    reference.title ? `Its video title: "${reference.title}".` : '',
    reference.channelTitle ? `Channel: ${reference.channelTitle}.` : '',
    reference.learnNote.trim() ? `The user wants to learn this from it (Vietnamese): "${reference.learnNote.trim()}".` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const answer = await getTextProvider().generate({
    purpose: 'idea.learn',
    system: `${SYSTEM_BASE}\nYou are the idea agent reading a thumbnail the user chose as a reference. You write down the ideas that make it work, in words, so the team can learn from it without copying the picture.`,
    images: [{ caption: 'The reference thumbnail:', mediaType, data }],
    prompt: `Our own video:\n${await describeProject(ctx)}\n\nThe picture is a reference thumbnail from another video. ${about}
Describe it, one or two short Vietnamese sentences each:
- hook: what makes a viewer stop and click.
- composition: where the subject, the text and the empty space sit, and how big they are.
- text: the style of the words (how many, how they are phrased, typeface feel, colours, outline). Describe the style; do not just repeat the words.
- color: palette, light, and how the subject separates from the background.
- emotion: the face and the mood.
Then takeaways: 2 to 4 short Vietnamese sentences on what to apply to OUR video's thumbnail. Ideas only: never tell the team to reuse this picture, its people, its logos or its exact wording.`,
    schema: ideaAnswer,
    effort: 'medium',
  });
  const idea: ReadIdea = {
    hook: short(answer.hook),
    composition: short(answer.composition),
    text: short(answer.text),
    color: short(answer.color),
    emotion: short(answer.emotion),
    takeaways: answer.takeaways.map(short).filter(Boolean).slice(0, 4),
  };
  if (!idea.hook || !idea.composition || idea.takeaways.length === 0) throw new AgentFailure('Idea agent chưa đọc được ý tưởng của mẫu này. Bạn chạy lại.');
  return idea;
}

/** What the simulated agent writes: fixed text that says it did not look at the picture. */
export function simulatedIdea(): ReadIdea {
  const note = 'Nội dung giả lập, chưa đọc từ ảnh.';
  return {
    hook: `Một chủ thể lớn và một câu hỏi ngắn. ${note}`,
    composition: `Chủ thể một bên, chữ bên còn lại. ${note}`,
    text: `Hai đến ba từ, chữ đậm có viền. ${note}`,
    color: `Chữ sáng trên nền tối. ${note}`,
    emotion: `Mặt biểu cảm rõ. ${note}`,
    takeaways: ['Bật Idea agent thật để đọc ý tưởng từ chính ảnh mẫu.'],
  };
}

/** Stores the reading on the reference and reports it; the design is not touched. */
export async function storeIdea(ctx: AgentContext, ideaReferenceId: string, idea: ReadIdea, isSimulated: boolean): Promise<AgentOutcome<Record<string, never>>> {
  const reference = await requireReference(ctx, ideaReferenceId);
  await updateIdeaReferenceIdea(ctx.tx, reference.id, { ...idea, isSimulated, readAt: new Date().toISOString() });
  const label = ideaReferenceLabel(reference).slice(0, 80);
  return {
    resultNote: `Đã đọc ý tưởng của mẫu "${label}"${isSimulated ? ' (giả lập)' : ''}`,
    output: {},
    event: { summary: `Read the idea of reference "${label}"${isSimulated ? ' (simulated, not read from the picture)' : ''}` },
  };
}
