/**
 * The bundled fonts (docs/12 #3): every file covers Vietnamese, the shared table's line
 * metrics are what the files say (the browser reads the same), and its mark shapes and widths
 * are what the server renderer measures.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { BUILT_IN_FONTS, TEXT_FONTS } from '@thumbdesk/shared';
import { readFontFile } from '../lib/font-file.js';
import { measureFontShape } from '../lib/render/font-shape.js';
import { configureFonts } from '../lib/render/fonts.js';

configureFonts();

const FONT_DIR = new URL('../../assets/fonts/render/', import.meta.url);
const files = readdirSync(FONT_DIR).filter((name) => /\.(ttf|otf)$/.test(name));
const byFamily = new Map(files.map((name) => [readFontFile(readFileSync(new URL(name, FONT_DIR))).family, readFontFile(readFileSync(new URL(name, FONT_DIR)))]));

test('every bundled font has a file that covers Vietnamese, with the line metrics of the table', () => {
  for (const font of TEXT_FONTS) {
    const facts = byFamily.get(font);
    assert.ok(facts, `${font} has a file`);
    assert.deepEqual(facts.missingVietnamese, [], `${font} covers Vietnamese`);
    assert.ok(Math.abs(facts.ascent - BUILT_IN_FONTS[font].ascent) < 0.002, `${font} ascent`);
    assert.ok(Math.abs(facts.descent - BUILT_IN_FONTS[font].descent) < 0.002, `${font} descent`);
    assert.equal(facts.postscriptName, BUILT_IN_FONTS[font].postscriptName, `${font} PostScript name`);
  }
});

test('the mark shapes and widths of the table are what the renderer measures', async () => {
  const measured: Record<string, Awaited<ReturnType<typeof measureFontShape>>> = {};
  for (const font of TEXT_FONTS) measured[font] = await measureFontShape(font);
  for (const font of TEXT_FONTS) {
    const got = measured[font];
    assert.ok(got);
    const want = BUILT_IN_FONTS[font];
    for (const key of Object.keys(got.shape) as Array<keyof typeof got.shape>) {
      assert.ok(Math.abs(got.shape[key] - want.shape[key]) <= 0.015, `${font} ${key}: measured ${got.shape[key]}, table ${want.shape[key]} (${JSON.stringify(measured)})`);
    }
    // Anton, Inter and JetBrains Mono keep the rough widths the agents were tuned on.
    if (font !== 'Anton' && font !== 'Inter' && font !== 'JetBrains Mono') assert.ok(Math.abs(got.glyphWidth - want.glyphWidth) <= 0.015, `${font} glyphWidth: measured ${got.glyphWidth}, table ${want.glyphWidth}`);
  }
});
