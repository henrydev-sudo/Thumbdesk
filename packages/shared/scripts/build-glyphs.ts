/**
 * Writes src/lib/glyph-data.ts: the outlines of the icons and emoji of the Elements picker
 * (docs/12 #7), as SVG path data with only absolute M, L, C and Z commands, so the browser
 * renderer, the server renderer and the PSD draw them from the same numbers.
 *
 * Sources (licences next to them in assets/glyphs):
 * - Icons: Lucide (ISC licence), read from the lucide-react package the web app already has.
 * - Emoji: Twemoji graphics by Twitter, Inc and other contributors (CC-BY 4.0), the SVG files
 *   in assets/glyphs/twemoji.
 *
 * Run from the repository root after changing a list: npx tsx packages/shared/scripts/build-glyphs.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const lucideDir = join(root, 'apps', 'web', 'node_modules', 'lucide-react', 'dist', 'esm', 'icons');
const twemojiDir = join(here, '..', 'assets', 'glyphs', 'twemoji');
const out = join(here, '..', 'src', 'lib', 'glyph-data.ts');

/** Icon id in ThumbDesk → Lucide icon name. */
const ICONS: Record<string, string> = {
  check: 'check',
  x: 'x',
  warning: 'triangle-alert',
  exclamation: 'circle-alert',
  question: 'circle-question-mark',
  'arrow-up': 'arrow-up',
  'arrow-down': 'arrow-down',
  'arrow-right': 'arrow-right',
  'arrow-left': 'arrow-left',
  'curved-arrow': 'redo-2',
  'curved-arrow-back': 'undo-2',
  'chart-up': 'trending-up',
  'chart-down': 'trending-down',
  fire: 'flame',
  clock: 'clock',
  dollar: 'dollar-sign',
  coin: 'circle-dollar-sign',
  money: 'banknote',
  heart: 'heart',
  star: 'star',
  lock: 'lock',
  play: 'play',
  eye: 'eye',
  'thumbs-up': 'thumbs-up',
  'thumbs-down': 'thumbs-down',
  lightning: 'zap',
  crown: 'crown',
  trophy: 'trophy',
  phone: 'smartphone',
  camera: 'camera',
  gift: 'gift',
  skull: 'skull',
  plus: 'plus',
  minus: 'minus',
  rocket: 'rocket',
  target: 'target',
  search: 'search',
  bell: 'bell',
  ban: 'ban',
  sparkles: 'sparkles',
  megaphone: 'megaphone',
};

/** Twemoji code points, file names in assets/glyphs/twemoji. */
const EMOJI = [
  '1f631', '1f602', '1f621', '1f92f', '1f62d', '1f525', '2705', '274c', '26a0', '1f4b0', '1f4af', '1f440', '1f449', '2764', '2b50', '1f680',
  '1f389', '1f4a5', '1f914', '1f64f', '1f60d', '1f60e', '1f973', '1f633', '1f62e', '1f911', '1f608', '1f480', '1f44d', '1f44e', '1f447', '1f446',
  '1f4aa', '1f44f', '1f929', '1f923', '1f4b8', '1f4c8', '1f4c9', '23f0', '1f381', '1f3c6', '1f195', '1f193', '2753', '2757', '1f48e', '26a1',
];

type Point = [number, number];
type Segment = { op: 'M' | 'L'; p: Point } | { op: 'C'; c1: Point; c2: Point; p: Point } | { op: 'Z' };

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i;

/** Reads SVG path data into absolute moves, lines, cubic curves and closes. */
function parsePath(d: string): Segment[] {
  let i = 0;
  const skip = () => {
    while (i < d.length && /[\s,]/.test(d[i] ?? '')) i += 1;
  };
  const number = (): number => {
    skip();
    const m = NUMBER.exec(d.slice(i));
    if (!m) throw new Error(`number expected at ${i} in ${d}`);
    i += m[0].length;
    return Number(m[0]);
  };
  const flag = (): number => {
    skip();
    const c = d[i];
    if (c !== '0' && c !== '1') throw new Error(`flag expected at ${i} in ${d}`);
    i += 1;
    return Number(c);
  };
  const hasNumber = () => {
    skip();
    return i < d.length && /[0-9.+-]/.test(d[i] ?? '');
  };
  const out: Segment[] = [];
  let cur: Point = [0, 0];
  let start: Point = [0, 0];
  let lastCubic: Point | null = null;
  let lastQuad: Point | null = null;
  let command = '';
  while (true) {
    skip();
    if (i >= d.length) break;
    const c = d[i] ?? '';
    if (/[a-zA-Z]/.test(c)) {
      command = c;
      i += 1;
    } else if (!command) throw new Error(`command expected in ${d}`);
    if (command.toUpperCase() === 'Z') {
      out.push({ op: 'Z' });
      cur = start;
      lastCubic = lastQuad = null;
      continue;
    }
    do {
      // Read again each time: the pairs after a move are lines.
      const rel = command === command.toLowerCase();
      const at = (x: number, y: number): Point => (rel ? [cur[0] + x, cur[1] + y] : [x, y]);
      const upper = command.toUpperCase();
      if (upper === 'M') {
        cur = at(number(), number());
        start = cur;
        out.push({ op: 'M', p: cur });
        lastCubic = lastQuad = null;
        // Further pairs after a move are lines.
        command = rel ? 'l' : 'L';
        if (!hasNumber()) break;
        continue;
      }
      if (upper === 'L') {
        cur = at(number(), number());
        out.push({ op: 'L', p: cur });
        lastCubic = lastQuad = null;
      } else if (upper === 'H') {
        const x = number();
        cur = [rel ? cur[0] + x : x, cur[1]];
        out.push({ op: 'L', p: cur });
        lastCubic = lastQuad = null;
      } else if (upper === 'V') {
        const y = number();
        cur = [cur[0], rel ? cur[1] + y : y];
        out.push({ op: 'L', p: cur });
        lastCubic = lastQuad = null;
      } else if (upper === 'C') {
        const c1 = at(number(), number());
        const c2 = at(number(), number());
        const p = at(number(), number());
        out.push({ op: 'C', c1, c2, p });
        cur = p;
        lastCubic = c2;
        lastQuad = null;
      } else if (upper === 'S') {
        const c1: Point = lastCubic ? [2 * cur[0] - lastCubic[0], 2 * cur[1] - lastCubic[1]] : cur;
        const c2 = at(number(), number());
        const p = at(number(), number());
        out.push({ op: 'C', c1, c2, p });
        cur = p;
        lastCubic = c2;
        lastQuad = null;
      } else if (upper === 'Q' || upper === 'T') {
        const q: Point = upper === 'Q' ? at(number(), number()) : lastQuad ? [2 * cur[0] - lastQuad[0], 2 * cur[1] - lastQuad[1]] : cur;
        const p = at(number(), number());
        out.push({ op: 'C', c1: [cur[0] + (2 / 3) * (q[0] - cur[0]), cur[1] + (2 / 3) * (q[1] - cur[1])], c2: [p[0] + (2 / 3) * (q[0] - p[0]), p[1] + (2 / 3) * (q[1] - p[1])], p });
        cur = p;
        lastQuad = q;
        lastCubic = null;
      } else if (upper === 'A') {
        const rx = number();
        const ry = number();
        const rotation = number();
        const large = flag();
        const sweep = flag();
        const p = at(number(), number());
        out.push(...arcToCubics(cur, rx, ry, rotation, large === 1, sweep === 1, p));
        cur = p;
        lastCubic = lastQuad = null;
      } else throw new Error(`unknown command ${command}`);
    } while (hasNumber());
  }
  return out;
}

/** An elliptical arc as cubic curves of at most 90° each (SVG 1.1 appendix F.6). */
function arcToCubics(from: Point, rxIn: number, ryIn: number, rotationDeg: number, large: boolean, sweep: boolean, to: Point): Segment[] {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0 || (from[0] === to[0] && from[1] === to[1])) return [{ op: 'L', p: to }];
  const phi = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (from[0] - to[0]) / 2;
  const dy = (from[1] - to[1]) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cx1 = (k * rx * y1) / ry;
  const cy1 = (-k * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (from[0] + to[0]) / 2;
  const cy = sin * cx1 + cos * cy1 + (from[1] + to[1]) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const theta = angle(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let delta = angle((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  const pieces = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2) - 1e-9));
  const step = delta / pieces;
  const t = (4 / 3) * Math.tan(step / 4);
  const point = (a: number): Point => [cx + rx * Math.cos(a) * cos - ry * Math.sin(a) * sin, cy + rx * Math.cos(a) * sin + ry * Math.sin(a) * cos];
  const tangent = (a: number): Point => [-rx * Math.sin(a) * cos - ry * Math.cos(a) * sin, -rx * Math.sin(a) * sin + ry * Math.cos(a) * cos];
  const out: Segment[] = [];
  for (let n = 0; n < pieces; n += 1) {
    const a1 = theta + n * step;
    const a2 = a1 + step;
    const p1 = point(a1);
    const p2 = n === pieces - 1 ? to : point(a2);
    const d1 = tangent(a1);
    const d2 = tangent(a2);
    out.push({ op: 'C', c1: [p1[0] + t * d1[0], p1[1] + t * d1[1]], c2: [p2[0] - t * d2[0], p2[1] - t * d2[1]], p: p2 });
  }
  return out;
}

/** A full ellipse as a closed path, turned `rotationDeg` around (ox, oy). */
function ellipsePath(cx: number, cy: number, rx: number, ry: number, rotationDeg = 0, ox = 0, oy = 0): Segment[] {
  const phi = (rotationDeg * Math.PI) / 180;
  const turn = (p: Point): Point => {
    const x = p[0] - ox;
    const y = p[1] - oy;
    return [ox + x * Math.cos(phi) - y * Math.sin(phi), oy + x * Math.sin(phi) + y * Math.cos(phi)];
  };
  const k = 0.5522847498;
  const pts = (list: Point[]) => list.map(turn);
  const [r, b, l, t] = pts([[cx + rx, cy], [cx, cy + ry], [cx - rx, cy], [cx, cy - ry]]) as [Point, Point, Point, Point];
  const c = pts([
    [cx + rx, cy + ry * k], [cx + rx * k, cy + ry],
    [cx - rx * k, cy + ry], [cx - rx, cy + ry * k],
    [cx - rx, cy - ry * k], [cx - rx * k, cy - ry],
    [cx + rx * k, cy - ry], [cx + rx, cy - ry * k],
  ]);
  const at = (n: number) => c[n] as Point;
  return [
    { op: 'M', p: r },
    { op: 'C', c1: at(0), c2: at(1), p: b },
    { op: 'C', c1: at(2), c2: at(3), p: l },
    { op: 'C', c1: at(4), c2: at(5), p: t },
    { op: 'C', c1: at(6), c2: at(7), p: r },
    { op: 'Z' },
  ];
}

const fmt = (v: number) => {
  const r = Math.round(v * 1000) / 1000;
  return (Object.is(r, -0) ? 0 : r).toString();
};

function toD(segments: Segment[]): string {
  return segments
    .map((s) => (s.op === 'Z' ? 'Z' : s.op === 'C' ? `C${[...s.c1, ...s.c2, ...s.p].map(fmt).join(' ')}` : `${s.op}${s.p.map(fmt).join(' ')}`))
    .join('');
}

type Attrs = Record<string, string>;

/** One SVG element (as Lucide's icon nodes or a Twemoji file list them) as path segments. */
function elementPath(tag: string, a: Attrs): Segment[] {
  const n = (key: string, fallback = 0) => (a[key] === undefined ? fallback : Number(a[key]));
  if (tag === 'path') return parsePath(a.d ?? '');
  if (tag === 'circle') return ellipsePath(n('cx'), n('cy'), n('r'), n('r'));
  if (tag === 'ellipse') {
    const turn = /rotate\(\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)\s*\)/.exec(a.transform ?? '');
    if (a.transform && !turn) throw new Error(`transform not handled: ${a.transform}`);
    return ellipsePath(n('cx'), n('cy'), n('rx'), n('ry'), turn ? Number(turn[1]) : 0, turn ? Number(turn[2]) : 0, turn ? Number(turn[3]) : 0);
  }
  if (tag === 'line') return [{ op: 'M', p: [n('x1'), n('y1')] }, { op: 'L', p: [n('x2'), n('y2')] }];
  if (tag === 'polyline' || tag === 'polygon') {
    const v = (a.points ?? '').trim().split(/[\s,]+/).map(Number);
    const segs: Segment[] = [];
    for (let i = 0; i + 1 < v.length; i += 2) segs.push({ op: i === 0 ? 'M' : 'L', p: [v[i] ?? 0, v[i + 1] ?? 0] });
    if (tag === 'polygon') segs.push({ op: 'Z' });
    return segs;
  }
  if (tag === 'rect') {
    const x = n('x');
    const y = n('y');
    const w = n('width');
    const h = n('height');
    const rx = Math.min(n('rx', n('ry')), w / 2);
    const ry = Math.min(n('ry', rx), h / 2);
    if (!rx) return parsePath(`M${x} ${y}H${x + w}V${y + h}H${x}Z`);
    return parsePath(`M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`);
  }
  throw new Error(`element not handled: ${tag}`);
}

function readAttrs(text: string): Attrs {
  const attrs: Attrs = {};
  for (const m of text.matchAll(/([a-zA-Z-]+)="([^"]*)"/g)) attrs[m[1] ?? ''] = m[2] ?? '';
  return attrs;
}

/** Twemoji uses #RGB shorthands; the renderers and the PSD get #RRGGBB. */
function longHex(color: string): string {
  const c = color.trim();
  if (/^#[0-9a-fA-F]{3}$/.test(c)) return `#${[...c.slice(1)].map((h) => h + h).join('')}`.toUpperCase();
  if (/^#[0-9a-fA-F]{6}$/.test(c)) return c.toUpperCase();
  throw new Error(`colour not handled: ${color}`);
}

async function lucideNode(name: string): Promise<Array<[string, Attrs]>> {
  let file = join(lucideDir, `${name}.mjs`);
  // Old names are files that only re-export the icon under its new name.
  const alias = /export \{ default \} from '\.\/([a-z0-9-]+)\.mjs'/.exec(readFileSync(file, 'utf8'));
  if (alias) file = join(lucideDir, `${alias[1]}.mjs`);
  const mod = (await import(pathToFileURL(file).href)) as { __iconData: { size: number; node: Array<[string, Attrs]> } };
  if (mod.__iconData.size !== 24) throw new Error(`${name}: unexpected size`);
  return mod.__iconData.node;
}

async function main(): Promise<void> {
  const icons: string[] = [];
  for (const [id, name] of Object.entries(ICONS)) {
    const node = await lucideNode(name);
    const d = node.map(([tag, attrs]) => toD(elementPath(tag, attrs))).join('');
    icons.push(`  '${id}': '${d}',`);
  }
  const emoji: string[] = [];
  for (const code of EMOJI) {
    const svg = readFileSync(join(twemojiDir, `${code}.svg`), 'utf8');
    if (!svg.includes('viewBox="0 0 36 36"')) throw new Error(`${code}: unexpected view box`);
    if (/<g[\s>]/.test(svg)) throw new Error(`${code}: groups not handled`);
    const parts: string[] = [];
    for (const m of svg.matchAll(/<(path|circle|ellipse|rect|polygon|polyline|line)\s([^>]*?)\/?>/g)) {
      const tag = m[1] ?? '';
      const attrs = readAttrs(m[2] ?? '');
      const fill = attrs.fill ? longHex(attrs.fill) : '#000000';
      const rule = attrs['fill-rule'] === 'evenodd' ? ", rule: 'evenodd'" : '';
      parts.push(`{ fill: '${fill}', d: '${toD(elementPath(tag, attrs))}'${rule} }`);
    }
    emoji.push(`  '${code}': [${parts.join(', ')}],`);
  }
  const text = `/* eslint-disable */
// Generated by packages/shared/scripts/build-glyphs.ts. Do not edit by hand.
//
// Icons: Lucide (https://lucide.dev), ISC licence, Copyright (c) 2026 Lucide Icons and
// Contributors; some icons derive from Feather, MIT licence, Copyright (c) 2013-present Cole
// Bemis. Full texts: packages/shared/assets/glyphs/lucide/LICENSE.
// Emoji: Twemoji graphics, Copyright 2020 Twitter, Inc and other contributors, licensed
// under CC-BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Full text:
// packages/shared/assets/glyphs/twemoji/LICENSE-GRAPHICS. Converted to absolute M, L, C, Z
// path data; shapes and colours unchanged.

/** Lucide outlines in a 24 × 24 box, drawn as lines 2 units wide with round ends and corners. */
export const ICON_PATHS: Record<string, string> = {
${icons.join('\n')}
};

/** Twemoji pictures in a 36 × 36 box: filled parts, bottom first. */
export const EMOJI_PARTS: Record<string, ReadonlyArray<{ fill: string; d: string; rule?: 'evenodd' }>> = {
${emoji.join('\n')}
};
`;
  writeFileSync(out, text);
  console.log(`wrote ${icons.length} icons and ${emoji.length} emoji to ${out}`);
}

await main();
