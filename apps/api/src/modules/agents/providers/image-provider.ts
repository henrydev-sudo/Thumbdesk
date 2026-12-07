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

/**
 * Image models that change one picture for the AI photo edits (docs/02 §6, Image agent). Each
 * call gets the layer's picture only (a PNG, no other part of the design) and returns a new
 * PNG; the caller fits it back to the expected size. Throws AgentFailure with a message for the
 * user, also when the provider's safety check blocks the result.
 */
export type PhotoEditor = {
  /** simulated: a labelled stand-in made on this machine, for the simulated Image agent. */
  kind: 'model' | 'simulated';
  /** Paints the missing sides: the picture is placed at `place` on a `canvas`-sized frame. */
  expand(request: { image: Buffer; width: number; height: number; canvas: { width: number; height: number }; place: { x: number; y: number } }): Promise<Buffer>;
  /** Repaints the white area of `mask` (same size as the picture) so the thing there is gone. */
  erase(request: { image: Buffer; mask: Buffer; width: number; height: number }): Promise<Buffer>;
  /** The picture twice as large, sharper. */
  upscale(request: { image: Buffer; width: number; height: number }): Promise<Buffer>;
  /** A face edit by instruction (English): the expression, or the light on the person. */
  instruct(request: { image: Buffer; width: number; height: number; prompt: string; kind: 'expression' | 'relight' }): Promise<Buffer>;
};

/** The model looked at the picture and found nothing to cut out. */
export class NoSubjectError extends Error {
  override name = 'NoSubjectError';
}
