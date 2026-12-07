/**
 * Reads what ThumbDesk needs from a TrueType or OpenType font file, without a font library:
 * that it is a real font, its names, its line metrics and which letters it has. Also writes a
 * copy of a font under another family name, for the server renderer (docs/12 #3): two
 * organisations may upload different fonts with the same name, and the renderer must never
 * mix them up.
 */

export type FontFormat = 'ttf' | 'otf';

export type FontFacts = {
  format: FontFormat;
  /** The family as a person would name it, style included unless it is Regular: "Montserrat ExtraBold". */
  family: string;
  /** PostScript name, what Photoshop looks the font up by. */
  postscriptName: string;
  /** Line metrics as shares of the font size, read the way Chrome reads them (see lineMetrics). */
  ascent: number;
  descent: number;
  /** Vietnamese letters the font has no glyph for; empty when it covers Vietnamese. */
  missingVietnamese: string[];
};

export class FontFileError extends Error {
  override name = 'FontFileError';
}

/** Every Vietnamese letter, capitals and small letters, precomposed. */
export const VIETNAMESE_LETTERS = [
  ...'ÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚÝàáâãèéêìíòóôõùúýĂăĐđĨĩŨũƠơƯư',
  ...Array.from({ length: 0x1ef9 - 0x1ea0 + 1 }, (_, i) => String.fromCodePoint(0x1ea0 + i)),
];

type Table = { tag: string; offset: number; length: number };

function tables(data: Buffer): Map<string, Table> {
  if (data.length < 12) throw new FontFileError('File quá nhỏ, không phải font.');
  const count = data.readUInt16BE(4);
  if (count === 0 || count > 200 || 12 + count * 16 > data.length) throw new FontFileError('Bảng mục lục của font bị hỏng.');
  const out = new Map<string, Table>();
  for (let i = 0; i < count; i += 1) {
    const at = 12 + i * 16;
    const tag = data.toString('latin1', at, at + 4);
    const offset = data.readUInt32BE(at + 8);
    const length = data.readUInt32BE(at + 12);
    if (offset + length > data.length) throw new FontFileError(`Bảng ${tag.trim()} của font nằm ngoài file. File bị hỏng hoặc tải lên chưa hết.`);
    out.set(tag, { tag, offset, length });
  }
  return out;
}

function need(all: Map<string, Table>, tag: string, minLength: number): Table {
  const t = all.get(tag);
  if (!t || t.length < minLength) throw new FontFileError(`Font thiếu bảng ${tag.trim()}, không dùng được.`);
  return t;
}

/** The container format from the first four bytes, or why the file is refused. */
export function sniffFont(data: Buffer): FontFormat {
  if (data.length < 4) throw new FontFileError('File quá nhỏ, không phải font.');
  const magic = data.readUInt32BE(0);
  if (magic === 0x00010000 || data.toString('latin1', 0, 4) === 'true') return 'ttf';
  if (data.toString('latin1', 0, 4) === 'OTTO') return 'otf';
  const tag = data.toString('latin1', 0, 4);
  if (tag === 'wOFF' || tag === 'wOF2') throw new FontFileError('Đây là font web (WOFF). Bạn tải bản TTF hoặc OTF của font.');
  if (tag === 'ttcf') throw new FontFileError('Đây là bộ nhiều font (TTC). Bạn tải từng font TTF hoặc OTF.');
  throw new FontFileError('File không phải font TTF hoặc OTF.');
}

const MAC_ROMAN_HIGH =
  'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';

function decodeName(bytes: Buffer, platform: number): string {
  if (platform === 0 || platform === 3) {
    let s = '';
    for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode(bytes.readUInt16BE(i));
    return s;
  }
  return [...bytes].map((b) => (b < 128 ? String.fromCharCode(b) : (MAC_ROMAN_HIGH[b - 128] ?? '?'))).join('');
}

/** The best string for a name id: Windows English first, then any Windows or Unicode name, then Macintosh. */
function readNames(data: Buffer, name: Table): Map<number, string> {
  const base = name.offset;
  const count = data.readUInt16BE(base + 2);
  const strings = base + data.readUInt16BE(base + 4);
  const ranked = new Map<number, { rank: number; value: string }>();
  for (let i = 0; i < count; i += 1) {
    const at = base + 6 + i * 12;
    if (at + 12 > base + name.length) break;
    const platform = data.readUInt16BE(at);
    const language = data.readUInt16BE(at + 4);
    const nameId = data.readUInt16BE(at + 6);
    const length = data.readUInt16BE(at + 8);
    const offset = data.readUInt16BE(at + 10);
    if (strings + offset + length > data.length) continue;
    const rank = platform === 3 && language === 0x409 ? 0 : platform === 3 || platform === 0 ? 1 : platform === 1 && language === 0 ? 2 : 3;
    const value = decodeName(data.subarray(strings + offset, strings + offset + length), platform).replace(/\0/g, '').trim();
    const seen = ranked.get(nameId);
    if (value && (!seen || rank < seen.rank)) ranked.set(nameId, { rank, value });
  }
  return new Map([...ranked].map(([id, v]) => [id, v.value]));
}

/** Code points the font maps to a glyph, from its best Unicode cmap subtable (format 4 or 12). */
function readCmap(data: Buffer, cmap: Table): (codePoint: number) => boolean {
  const base = cmap.offset;
  const count = data.readUInt16BE(base + 2);
  const subtables: Array<{ platform: number; encoding: number; offset: number }> = [];
  for (let i = 0; i < count; i += 1) {
    const at = base + 4 + i * 8;
    if (at + 8 > base + cmap.length) break;
    subtables.push({ platform: data.readUInt16BE(at), encoding: data.readUInt16BE(at + 2), offset: base + data.readUInt32BE(at + 4) });
  }
  const pick = (platform: number, encodings: number[], format: number) =>
    subtables.find((s) => s.platform === platform && encodings.includes(s.encoding) && s.offset + 2 <= data.length && data.readUInt16BE(s.offset) === format);
  const full = pick(3, [10], 12) ?? pick(0, [4, 6], 12);
  if (full) {
    const groups = data.readUInt32BE(full.offset + 12);
    const ranges: Array<[number, number, number]> = [];
    for (let i = 0; i < groups && full.offset + 16 + i * 12 + 12 <= data.length; i += 1) {
      const at = full.offset + 16 + i * 12;
      ranges.push([data.readUInt32BE(at), data.readUInt32BE(at + 4), data.readUInt32BE(at + 8)]);
    }
    return (cp) => ranges.some(([start, end, glyph]) => cp >= start && cp <= end && glyph + (cp - start) !== 0);
  }
  const bmp = pick(3, [1, 0], 4) ?? pick(0, [0, 1, 2, 3], 4);
  if (!bmp) throw new FontFileError('Font không có bảng ký tự Unicode, không dùng được.');
  const at = bmp.offset;
  const segments = data.readUInt16BE(at + 6) / 2;
  const ends = at + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const rangeOffsets = deltas + segments * 2;
  if (rangeOffsets + segments * 2 > data.length) throw new FontFileError('Bảng ký tự của font bị hỏng.');
  return (cp) => {
    if (cp > 0xffff) return false;
    for (let s = 0; s < segments; s += 1) {
      const end = data.readUInt16BE(ends + s * 2);
      if (cp > end) continue;
      const start = data.readUInt16BE(starts + s * 2);
      if (cp < start) return false;
      const delta = data.readInt16BE(deltas + s * 2);
      const rangeOffset = data.readUInt16BE(rangeOffsets + s * 2);
      if (rangeOffset === 0) return ((cp + delta) & 0xffff) !== 0;
      const glyphAt = rangeOffsets + s * 2 + rangeOffset + (cp - start) * 2;
      if (glyphAt + 2 > data.length) return false;
      const glyph = data.readUInt16BE(glyphAt);
      return glyph !== 0 && ((glyph + delta) & 0xffff) !== 0;
    }
    return false;
  };
}

/**
 * Ascent and descent as Chrome (Skia on FreeType) reads them, so the server puts every
 * baseline where the browser does: the typographic metrics of the OS/2 table when the font
 * asks for them (USE_TYPO_METRICS), else the hhea table; a table of zeros falls back like
 * FreeType does (hhea, then typographic, then Windows metrics).
 */
function lineMetrics(data: Buffer, all: Map<string, Table>, unitsPerEm: number): { ascent: number; descent: number } {
  const hhea = need(all, 'hhea', 36);
  const hheaAscent = data.readInt16BE(hhea.offset + 4);
  const hheaDescent = data.readInt16BE(hhea.offset + 6);
  const os2 = all.get('OS/2');
  const hasOs2 = os2 !== undefined && os2.length >= 78;
  const typo = hasOs2 ? { ascent: data.readInt16BE(os2.offset + 68), descent: data.readInt16BE(os2.offset + 70) } : null;
  const win = hasOs2 ? { ascent: data.readUInt16BE(os2.offset + 74), descent: -data.readUInt16BE(os2.offset + 76) } : null;
  const usesTypo = hasOs2 && (data.readUInt16BE(os2.offset + 62) & 0x80) !== 0;
  let chosen = { ascent: hheaAscent, descent: hheaDescent };
  if (usesTypo && typo) chosen = typo;
  else if (hheaAscent === 0 && hheaDescent === 0 && typo) chosen = typo.ascent !== 0 || typo.descent !== 0 ? typo : (win ?? typo);
  return { ascent: chosen.ascent / unitsPerEm, descent: -chosen.descent / unitsPerEm };
}

/** Reads and checks a TrueType or OpenType font file. Throws FontFileError, in Vietnamese, when it is not a usable font. */
export function readFontFile(data: Buffer): FontFacts {
  const format = sniffFont(data);
  const all = tables(data);
  for (const tag of ['cmap', 'name', 'hmtx', 'maxp']) need(all, tag, 6);
  if (format === 'ttf' && (!all.has('glyf') || !all.has('loca'))) throw new FontFileError('Font TrueType thiếu bảng hình chữ (glyf), không dùng được.');
  if (format === 'otf' && !all.has('CFF ') && !all.has('CFF2')) throw new FontFileError('Font OpenType thiếu bảng hình chữ (CFF), không dùng được.');
  const head = need(all, 'head', 54);
  if (data.readUInt32BE(head.offset + 12) !== 0x5f0f3cf5) throw new FontFileError('Bảng head của font bị hỏng.');
  const unitsPerEm = data.readUInt16BE(head.offset + 18);
  if (unitsPerEm < 16 || unitsPerEm > 16384) throw new FontFileError('Font có cỡ ô chữ không hợp lệ.');
  const names = readNames(data, need(all, 'name', 6));
  const typographic = names.get(16) ?? names.get(1);
  if (!typographic) throw new FontFileError('Font không có tên họ font (family name).');
  const style = names.get(17) ?? names.get(2) ?? '';
  const family = style && !/^(regular|normal|book|roman)$/i.test(style) && !typographic.toLowerCase().endsWith(style.toLowerCase()) ? `${typographic} ${style}` : typographic;
  const has = readCmap(data, need(all, 'cmap', 4));
  const missingVietnamese = VIETNAMESE_LETTERS.filter((letter) => !has(letter.codePointAt(0) ?? 0));
  const metrics = lineMetrics(data, all, unitsPerEm);
  if (!(metrics.ascent > 0) || metrics.ascent + metrics.descent <= 0) throw new FontFileError('Font có số đo dòng không hợp lệ.');
  return {
    format,
    family: family.slice(0, 120),
    postscriptName: (names.get(6) ?? family.replace(/\s+/g, '')).slice(0, 120),
    ascent: metrics.ascent,
    descent: metrics.descent,
    missingVietnamese,
  };
}

function checksum(table: Buffer): number {
  let sum = 0;
  for (let i = 0; i < table.length; i += 4) {
    const word = (table[i] ?? 0) * 0x1000000 + ((table[i + 1] ?? 0) << 16) + ((table[i + 2] ?? 0) << 8) + (table[i + 3] ?? 0);
    sum = (sum + word) >>> 0;
  }
  return sum;
}

function utf16be(text: string): Buffer {
  const out = Buffer.alloc(text.length * 2);
  for (let i = 0; i < text.length; i += 1) out.writeUInt16BE(text.charCodeAt(i), i * 2);
  return out;
}

/**
 * A copy of the font whose only names are `family` (family, full and PostScript name, style
 * Regular). The glyphs, metrics and every other table stay byte for byte the same; the
 * original file is not changed (CLAUDE.md trust rule 1).
 */
export function renameFont(data: Buffer, family: string): Buffer {
  sniffFont(data);
  const all = tables(data);
  need(all, 'name', 6);
  const records: Array<[number, string]> = [
    [1, family],
    [2, 'Regular'],
    [3, family],
    [4, family],
    [6, family.replace(/[^A-Za-z0-9-]/g, '')],
  ];
  const strings = records.map(([, text]) => utf16be(text));
  const header = Buffer.alloc(6 + records.length * 12);
  header.writeUInt16BE(0, 0);
  header.writeUInt16BE(records.length, 2);
  header.writeUInt16BE(header.length, 4);
  let offset = 0;
  records.forEach(([nameId], i) => {
    const at = 6 + i * 12;
    header.writeUInt16BE(3, at);
    header.writeUInt16BE(1, at + 2);
    header.writeUInt16BE(0x409, at + 4);
    header.writeUInt16BE(nameId, at + 6);
    header.writeUInt16BE(strings[i]?.length ?? 0, at + 8);
    header.writeUInt16BE(offset, at + 10);
    offset += strings[i]?.length ?? 0;
  });
  const table = Buffer.concat([header, ...strings]);
  const padded = Buffer.concat([table, Buffer.alloc((4 - (table.length % 4)) % 4)]);
  // The new name table goes at the end, 4-byte aligned; its directory entry points there.
  const start = Math.ceil(data.length / 4) * 4;
  const out = Buffer.concat([data, Buffer.alloc(start - data.length), padded]);
  const count = out.readUInt16BE(4);
  for (let i = 0; i < count; i += 1) {
    const at = 12 + i * 16;
    if (out.toString('latin1', at, at + 4) !== 'name') continue;
    out.writeUInt32BE(checksum(padded), at + 4);
    out.writeUInt32BE(start, at + 8);
    out.writeUInt32BE(table.length, at + 12);
  }
  return out;
}
