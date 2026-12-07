import type { FontShape } from '@thumbdesk/shared';
import { rasterize } from './font-host.js';
import { advances, fontAttrs } from './render-document.js';

/**
 * Measures a font the way the "Accents may touch" warning and the agents need it (docs/12 #3):
 * how high its Vietnamese marks reach, how low its tails hang, and how wide its capitals run.
 * The letters are drawn large by the server renderer and their ink is read; the bundled
 * fonts' numbers in BUILT_IN_FONTS come from here (a test checks they still match), and an
 * uploaded font is measured once when it is uploaded.
 */

const SIZE = 200;
/** Room above the baseline (three font sizes) and below it (one). */
const ABOVE = SIZE * 3;
const BELOW = SIZE;

export const SHAPE_PROBES = {
  capTop: 'HIEKTLNM',
  capOneMark: 'ÁÀẢÃÂĂÉÈẺẼÊÍÌỈĨÓÒỎÕÔƠÚÙỦŨƯÝỲỶỸ',
  capTwoMarks: 'ẤẦẨẪẮẰẲẴẾỀỂỄỐỒỔỖ',
  lowOneMark: 'áàảãâăéèẻẽêóòỏõôơúùủũưýỳỷỹ',
  lowTwoMarks: 'ấầẩẫắằẳẵếềểễốồổỗ',
  hang: 'ẠẶẬẸỆỊỌỘỢỤỰỴạặậẹệịọộợụự',
} as const;

/** A line of capitals and spaces, as thumbnail text usually is, for the agents' rough widths. */
const WIDTH_SAMPLE = 'NỔ MÁY THỬ NGAY ĐỈNH CAO QUÁ';
/** Rough widths stay on the wide side, so text an agent places fits. */
const WIDE_SIDE = 1.1;

/** Highest and lowest ink row of `text`, as shares of the font size from the baseline (up is positive). */
async function inkRange(fontFamily: string, text: string): Promise<{ top: number; bottom: number }> {
  const width = Math.ceil(([...text].length + 2) * SIZE * 1.4);
  const height = ABOVE + BELOW;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><text x="${SIZE / 2}" y="${ABOVE}" ${fontAttrs(fontFamily, SIZE)} fill="#fff">${text}</text></svg>`;
  const { data, info } = await rasterize(svg, [fontFamily]);
  let first = -1;
  let last = -1;
  for (let y = 0; y < info.height; y += 1) {
    let isInked = false;
    for (let x = 0; x < info.width && !isInked; x += 1) isInked = (data[(y * info.width + x) * 4 + 3] ?? 0) > 96;
    if (!isInked) continue;
    if (first < 0) first = y;
    last = y;
  }
  if (first < 0) return { top: 0, bottom: 0 };
  return { top: (ABOVE - first) / SIZE, bottom: (ABOVE - last - 1) / SIZE };
}

const round = (value: number) => Math.round(value * 100) / 100;

/** The shape of a font's marks and its average width, for a font the server renderer can draw (bundled, or prepared with prepareOrgFonts). */
export async function measureFontShape(fontFamily: string): Promise<{ shape: FontShape; glyphWidth: number }> {
  const [capTop, capOneMark, capTwoMarks, lowOneMark, lowTwoMarks, hang] = await Promise.all([
    inkRange(fontFamily, SHAPE_PROBES.capTop),
    inkRange(fontFamily, SHAPE_PROBES.capOneMark),
    inkRange(fontFamily, SHAPE_PROBES.capTwoMarks),
    inkRange(fontFamily, SHAPE_PROBES.lowOneMark),
    inkRange(fontFamily, SHAPE_PROBES.lowTwoMarks),
    inkRange(fontFamily, SHAPE_PROBES.hang),
  ]);
  const [advance] = await advances(fontFamily, [WIDTH_SAMPLE]);
  return {
    shape: {
      capTop: round(capTop.top),
      capOneMark: round(capOneMark.top),
      capTwoMarks: round(capTwoMarks.top),
      lowOneMark: round(lowOneMark.top),
      lowTwoMarks: round(lowTwoMarks.top),
      hang: round(Math.max(0, -hang.bottom)),
    },
    glyphWidth: round(((advance ?? 0) / [...WIDTH_SAMPLE].length) * WIDE_SIDE),
  };
}
