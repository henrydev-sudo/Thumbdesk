/** Image models behind the agents (docs/02-ai-agents.md §6). */
export type ImageProvider = {
  /**
   * Background removal: returns a grey-on-black or alpha mask of the subject, any size.
   * Throws NoSubjectError when the picture has no subject to lift.
   */
  subjectMask(image: Buffer): Promise<Buffer>;
};

/** Image models that draw a new picture from a description (docs/02-ai-agents.md §6). */
export type ImageGenerator = {
  /** One picture, PNG, close to the asked size. Throws AgentFailure with a message for the user. */
  generate(request: { prompt: string; width: number; height: number }): Promise<Buffer>;
};

/** The model looked at the picture and found nothing to cut out. */
export class NoSubjectError extends Error {
  override name = 'NoSubjectError';
}
