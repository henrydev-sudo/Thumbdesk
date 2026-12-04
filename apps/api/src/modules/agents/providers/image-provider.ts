/** Image models behind the agents (docs/02-ai-agents.md §6). */
export type ImageProvider = {
  /** Background removal: returns a grey-on-black or alpha mask of the subject, any size. */
  subjectMask(image: Buffer): Promise<Buffer>;
};
