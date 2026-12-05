/** Claude drawing SVG for the Image agent: what the server keeps of the model's markup, and the picture it renders. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { cleanSvg, createClaudeSvgGenerator } from '../modules/agents/providers/claude-svg.js';
import type { TextProvider, TextRequest } from '../modules/agents/providers/text-provider.js';

test('only shapes stay: scripts, outside files, links, handlers and entities are removed', () => {
  const dirty = `Here you go:
<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="10" height="10" onload="alert(1)">
<script>alert(1)</script>
<style>@import url(http://evil/x.css); rect { fill: url(#g) }</style>
<defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs>
<image href="file:///etc/passwd" width="10" height="10"/>
<use xlink:href="file:///etc/hosts#x"/><use href="#g"/>
<rect width="10" height="10" fill="url(#g)" style="filter:url(http://evil/f)"/>
<foreignObject><div>hi</div></foreignObject>
</svg> trailing words`;
  const svg = cleanSvg(dirty);
  assert.ok(svg);
  for (const bad of ['<script', 'onload', 'ENTITY', 'file://', 'http://evil', '<image', '<foreignObject', 'trailing', 'Here you go']) assert.ok(!svg.includes(bad), `removed ${bad}`);
  assert.ok(svg.includes('fill="url(#g)"'), 'links inside the picture stay');
  assert.ok(svg.includes('<use href="#g"/>'));
  assert.equal(cleanSvg('no svg here'), null);
});

test('the drawn SVG becomes a PNG of the asked size; an object keeps its transparency', async () => {
  const requests: Array<TextRequest<unknown>> = [];
  const stub: TextProvider = {
    async generate<T>(request: TextRequest<T>): Promise<T> {
      requests.push(request as TextRequest<unknown>);
      return request.schema.parse({ svg: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><circle cx="100" cy="100" r="50" fill="#E07A2E"/></svg>' });
    },
  };
  const generator = createClaudeSvgGenerator(() => stub);
  assert.equal(generator.kind, 'illustration');
  const png = await generator.generate({ prompt: 'an orange ball', width: 400, height: 400, isTransparent: true });
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [400, 400]);
  assert.equal(data[(200 * 400 + 200) * 4 + 3], 255, 'the subject is solid');
  assert.equal(data[(5 * 400 + 5) * 4 + 3], 0, 'around it is transparent');
  assert.match(requests[0]?.prompt ?? '', /an orange ball/);
  assert.match(requests[0]?.prompt ?? '', /Transparent background/);
});
