import sharp from 'sharp';
import * as z4 from 'zod/v4';
import { AgentFailure } from '../agent-types.js';
import type { ImageGenerator } from './image-provider.js';
import type { TextProvider } from './text-provider.js';

const MAX_SVG_BYTES = 400_000;

/**
 * A model's SVG is data, not markup to trust: no scripts, no event handlers, no outside
 * files or links (librsvg could read a local file through an href), no entities. What is
 * left is shapes, gradients, filters and text. Returns null when nothing usable is left.
 */
export function cleanSvg(raw: string): string | null {
  let svg = raw.trim();
  const start = svg.indexOf('<svg');
  const end = svg.lastIndexOf('</svg>');
  if (start < 0 || end < start) return null;
  svg = svg.slice(start, end + '</svg>'.length);
  if (Buffer.byteLength(svg) > MAX_SVG_BYTES) return null;
  svg = svg
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!(DOCTYPE|ENTITY)[\s\S]*?>/gi, '')
    .replace(/<(script|foreignObject|iframe|object|embed|audio|video|image)\b[^>]*\/>/gi, '')
    .replace(/<(script|foreignObject|iframe|object|embed|audio|video|image)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/\s(on[a-z]+)\s*=\s*("[^"]*"|'[^']*')/gi, '')
    // Only links inside the picture (#id) stay.
    .replace(/\s(xlink:href|href)\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '')
    .replace(/url\(\s*(['"]?)(?!#)[^)]*\)/gi, 'none');
  return /<svg[\s>]/.test(svg) ? svg : null;
}

const answerSchema = z4.object({ svg: z4.string() });

/**
 * ImageGenerator on the text model: Claude draws the picture as an SVG illustration and the
 * server renders it to PNG. It needs no image service, so the Image agent can be tried with
 * only the Claude agents set up. The result is an illustration, not a photo.
 */
export function createClaudeSvgGenerator(text: () => TextProvider): ImageGenerator {
  return {
    kind: 'illustration',
    async generate({ prompt, width, height, isTransparent }) {
      const answer = await text().generate({
        purpose: 'image.draw',
        system: 'You are an illustrator for YouTube thumbnails. You draw by writing one self-contained SVG document. Answer with the SVG only, in the svg field.',
        prompt: `Draw this picture as an SVG illustration: ${prompt}

Rules:
- Root element: <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">.
- ${isTransparent ? 'Transparent background: draw only the subject, whole, centred, filling about 80% of the canvas. No background rectangle.' : 'Fill the whole canvas: the scene reaches every edge.'}
- Bold, simple shapes with strong contrast that read at phone size; gradients and soft shadows for depth; a consistent light direction.
- Use only shapes, paths, gradients, filters and clip paths. No text, no letters, no <image>, no external links, no scripts, no fonts.
- Keep it under 60 KB.`,
        schema: answerSchema,
        effort: 'medium',
        maxTokens: 32000,
      });
      const svg = cleanSvg(answer.svg);
      if (!svg) throw new AgentFailure('Claude chưa vẽ được ảnh hợp lệ. Bạn chạy lại hoặc mô tả đơn giản hơn.');
      try {
        return await sharp(Buffer.from(svg))
          .resize(width, height, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .png()
          .toBuffer();
      } catch (error) {
        console.error('SVG from Claude did not render', error);
        throw new AgentFailure('Ảnh Claude vẽ bị lỗi, không dựng được. Bạn chạy lại.');
      }
    },
  };
}
