/** Image models behind the agents (docs/02-ai-agents.md §6). */
export type ImageProvider = {
  /**
   * Background removal: returns a grey-on-black or alpha mask of the subject, any size.
   * Throws NoSubjectError when the picture has no subject to lift.
   */
  subjectMask(image: Buffer, options?: { model?: string }): Promise<Buffer>;
};

/** Image models that draw a new picture from a description (docs/02-ai-agents.md §6). */
export type ImageGenerator = {
  /** photo: an image model (fal.ai); illustration: Claude drawing SVG. Decides the layer note. */
  kind: 'photo' | 'illustration';
  /**
   * One picture, PNG, close to the asked size. isTransparent: the subject alone on a
   * transparent background (an illustration can; a photo model ignores it and is cut out).
   * Throws AgentFailure with a message for the user.
   */
  generate(request: { prompt: string; width: number; height: number; isTransparent?: boolean; model?: string }): Promise<Buffer>;
};

/** The model looked at the picture and found nothing to cut out. */
export class NoSubjectError extends Error {
  override name = 'NoSubjectError';
}
