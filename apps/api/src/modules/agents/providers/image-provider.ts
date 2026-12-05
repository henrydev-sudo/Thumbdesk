/** Image models behind the agents (docs/02-ai-agents.md §6). */
export type ImageProvider = {
  /**
   * Background removal: returns a grey-on-black or alpha mask of the subject, any size.
   * Throws NoSubjectError when the picture has no subject to lift.
   */
  subjectMask(image: Buffer): Promise<Buffer>;
};

/** The model looked at the picture and found nothing to cut out. */
export class NoSubjectError extends Error {
  override name = 'NoSubjectError';
}
