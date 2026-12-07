/**
 * QR code encoder (ISO/IEC 18004), byte mode, error correction level M, versions 1-10.
 * Hand-written because the project adds no dependencies; used for the two-step sign-in setup URI.
 */

/** Per version at level M: EC codewords per block and the block groups as [count, dataCodewords]. */
interface BlockLayout {
  ecPerBlock: number;
  groups: ReadonlyArray<readonly [number, number]>;
}

const LEVEL_M_BLOCKS: readonly BlockLayout[] = [
  { ecPerBlock: 10, groups: [[1, 16]] },
  { ecPerBlock: 16, groups: [[1, 28]] },
  { ecPerBlock: 26, groups: [[1, 44]] },
  { ecPerBlock: 18, groups: [[2, 32]] },
  { ecPerBlock: 24, groups: [[2, 43]] },
  { ecPerBlock: 16, groups: [[4, 27]] },
  { ecPerBlock: 18, groups: [[4, 31]] },
  { ecPerBlock: 22, groups: [[2, 38], [2, 39]] },
  { ecPerBlock: 22, groups: [[3, 36], [2, 37]] },
  { ecPerBlock: 26, groups: [[4, 43], [1, 44]] },
];

/** Alignment pattern centre coordinates per version (rows and columns use the same list). */
const ALIGNMENT_POSITIONS: ReadonlyArray<readonly number[]> = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

const MAX_VERSION = 10;
/** Format bits for level M are 00. */
const LEVEL_M_FORMAT_BITS = 0b00;

function layoutFor(version: number): BlockLayout {
  const layout = LEVEL_M_BLOCKS[version - 1];
  if (!layout) throw new Error(`QR version ${version} is not supported`);
  return layout;
}

function dataCapacity(version: number): number {
  return layoutFor(version).groups.reduce((sum, [count, size]) => sum + count * size, 0);
}

function charCountBits(version: number): number {
  return version <= 9 ? 8 : 16;
}

// --- GF(256) arithmetic with primitive polynomial 0x11D ---

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255] ?? 0;
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[(GF_LOG[a] ?? 0) + (GF_LOG[b] ?? 0)] ?? 0;
}

/** Generator polynomial (x - a^0)(x - a^1)...(x - a^(degree-1)), leading 1 dropped, highest power first. */
function rsGenerator(degree: number): number[] {
  const coefficients = new Array<number>(degree).fill(0);
  coefficients[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      coefficients[j] = gfMul(coefficients[j] ?? 0, root) ^ (coefficients[j + 1] ?? 0);
    }
    root = gfMul(root, 0x02);
  }
  return coefficients;
}

function rsRemainder(data: readonly number[], generator: readonly number[]): number[] {
  const remainder = new Array<number>(generator.length).fill(0);
  for (const byte of data) {
    const factor = byte ^ (remainder.shift() ?? 0);
    remainder.push(0);
    for (let i = 0; i < generator.length; i++) {
      remainder[i] = (remainder[i] ?? 0) ^ gfMul(generator[i] ?? 0, factor);
    }
  }
  return remainder;
}

// --- Data encoding ---

function chooseVersion(byteLength: number): number {
  for (let version = 1; version <= MAX_VERSION; version++) {
    const bitsNeeded = 4 + charCountBits(version) + byteLength * 8;
    if (bitsNeeded <= dataCapacity(version) * 8) return version;
  }
  throw new Error(`Text is too long for a QR code (${byteLength} bytes; version ${MAX_VERSION}-M holds at most 213)`);
}

function encodeData(bytes: Uint8Array, version: number): number[] {
  const bits: number[] = [];
  const append = (value: number, length: number): void => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  append(0b0100, 4);
  append(bytes.length, charCountBits(version));
  for (const byte of bytes) append(byte, 8);

  const capacityBits = dataCapacity(version) * 8;
  append(0, Math.min(4, capacityBits - bits.length));
  append(0, (8 - (bits.length % 8)) % 8);

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | (bits[i + j] ?? 0);
    codewords.push(byte);
  }
  for (let pad = 0xec; codewords.length < capacityBits / 8; pad ^= 0xec ^ 0x11) codewords.push(pad);
  return codewords;
}

/** Splits data into blocks, appends Reed-Solomon codewords and interleaves. */
function addErrorCorrection(data: readonly number[], version: number): number[] {
  const { ecPerBlock, groups } = layoutFor(version);
  const generator = rsGenerator(ecPerBlock);
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let offset = 0;
  for (const [count, size] of groups) {
    for (let b = 0; b < count; b++) {
      const block = data.slice(offset, offset + size);
      offset += size;
      dataBlocks.push(block);
      ecBlocks.push(rsRemainder(block, generator));
    }
  }

  const result: number[] = [];
  const longest = Math.max(...dataBlocks.map((block) => block.length));
  for (let i = 0; i < longest; i++) {
    for (const block of dataBlocks) if (i < block.length) result.push(block[i] ?? 0);
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const block of ecBlocks) result.push(block[i] ?? 0);
  }
  return result;
}

// --- Matrix construction ---

class QrGrid {
  readonly size: number;
  readonly modules: boolean[][];
  readonly isFunction: boolean[][];

  constructor(readonly version: number) {
    this.size = 17 + 4 * version;
    this.modules = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false));
    this.isFunction = Array.from({ length: this.size }, () => new Array<boolean>(this.size).fill(false));
  }

  get(x: number, y: number): boolean {
    return this.modules[y]?.[x] ?? false;
  }

  setFunction(x: number, y: number, isDark: boolean): void {
    const row = this.modules[y];
    const functionRow = this.isFunction[y];
    if (!row || !functionRow || x < 0 || x >= this.size) return;
    row[x] = isDark;
    functionRow[x] = true;
  }

  drawFunctionPatterns(): void {
    for (let i = 0; i < this.size; i++) {
      this.setFunction(6, i, i % 2 === 0);
      this.setFunction(i, 6, i % 2 === 0);
    }
    this.drawFinder(3, 3);
    this.drawFinder(this.size - 4, 3);
    this.drawFinder(3, this.size - 4);

    const positions = ALIGNMENT_POSITIONS[this.version - 1] ?? [];
    const last = positions.length - 1;
    positions.forEach((cy, i) => {
      positions.forEach((cx, j) => {
        const overlapsFinder = (i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0);
        if (!overlapsFinder) this.drawAlignment(cx, cy);
      });
    });

    // Reserve format areas (real bits are drawn after masking) and draw version information.
    this.drawFormatBits(0);
    this.drawVersion();
  }

  /** Finder (7x7) plus its one-module light separator, centred at (cx, cy). */
  private drawFinder(cx: number, cy: number): void {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        this.setFunction(cx + dx, cy + dy, distance !== 2 && distance !== 4);
      }
    }
  }

  private drawAlignment(cx: number, cy: number): void {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        this.setFunction(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }

  drawFormatBits(mask: number): void {
    const data = (LEVEL_M_FORMAT_BITS << 3) | mask;
    let remainder = data;
    for (let i = 0; i < 10; i++) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
    const bits = ((data << 10) | remainder) ^ 0x5412;
    const bit = (i: number): boolean => ((bits >>> i) & 1) === 1;
    const s = this.size;

    // Copy around the top-left finder.
    for (let i = 0; i <= 5; i++) this.setFunction(8, i, bit(i));
    this.setFunction(8, 7, bit(6));
    this.setFunction(8, 8, bit(7));
    this.setFunction(7, 8, bit(8));
    for (let i = 9; i < 15; i++) this.setFunction(14 - i, 8, bit(i));

    // Copy split between the other two finders.
    for (let i = 0; i < 8; i++) this.setFunction(s - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) this.setFunction(8, s - 15 + i, bit(i));
    this.setFunction(8, s - 8, true); // dark module
  }

  private drawVersion(): void {
    if (this.version < 7) return;
    let remainder = this.version;
    for (let i = 0; i < 12; i++) remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25);
    const bits = (this.version << 12) | remainder;
    for (let i = 0; i < 18; i++) {
      const isDark = ((bits >>> i) & 1) === 1;
      const a = this.size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      this.setFunction(a, b, isDark);
      this.setFunction(b, a, isDark);
    }
  }

  /** Places codewords in the two-column zigzag, bottom-right first, skipping the vertical timing column. */
  drawCodewords(codewords: readonly number[]): void {
    let bitIndex = 0;
    const totalBits = codewords.length * 8;
    for (let right = this.size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      const isUpward = ((right + 1) & 2) === 0;
      for (let vertical = 0; vertical < this.size; vertical++) {
        const y = isUpward ? this.size - 1 - vertical : vertical;
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const row = this.modules[y];
          if (!row || this.isFunction[y]?.[x]) continue;
          if (bitIndex < totalBits) {
            const byte = codewords[bitIndex >>> 3] ?? 0;
            row[x] = ((byte >>> (7 - (bitIndex & 7))) & 1) === 1;
            bitIndex++;
          }
        }
      }
    }
  }

  /** XOR is its own inverse, so calling this twice with the same mask restores the grid. */
  applyMask(mask: number): void {
    for (let y = 0; y < this.size; y++) {
      const row = this.modules[y];
      if (!row) continue;
      for (let x = 0; x < this.size; x++) {
        if (!this.isFunction[y]?.[x] && maskBit(mask, y, x)) row[x] = !row[x];
      }
    }
  }

  penalty(): number {
    const s = this.size;
    let score = 0;

    // Rule 1: runs of five or more same-colour modules in a row or column.
    // Rule 3: finder-like 1:1:3:1:1 pattern with four light modules on either side.
    for (let line = 0; line < s; line++) {
      for (const isRow of [true, false]) {
        const at = (k: number): boolean => (isRow ? this.get(k, line) : this.get(line, k));
        let runLength = 1;
        for (let k = 1; k <= s; k++) {
          if (k < s && at(k) === at(k - 1)) {
            runLength++;
          } else {
            if (runLength >= 5) score += 3 + (runLength - 5);
            runLength = 1;
          }
        }
        for (let k = 0; k + 11 <= s; k++) {
          if (matchesAt(at, k, FINDER_LIKE_A) || matchesAt(at, k, FINDER_LIKE_B)) score += 40;
        }
      }
    }

    // Rule 2: 2x2 blocks of one colour.
    for (let y = 0; y < s - 1; y++) {
      for (let x = 0; x < s - 1; x++) {
        const c = this.get(x, y);
        if (c === this.get(x + 1, y) && c === this.get(x, y + 1) && c === this.get(x + 1, y + 1)) score += 3;
      }
    }

    // Rule 4: balance of dark and light modules.
    let dark = 0;
    for (const row of this.modules) for (const isDark of row) if (isDark) dark++;
    const percent = (dark * 100) / (s * s);
    score += 10 * Math.floor(Math.abs(percent - 50) / 5);
    return score;
  }
}

const FINDER_LIKE_A = [true, false, true, true, true, false, true, false, false, false, false] as const;
const FINDER_LIKE_B = [false, false, false, false, true, false, true, true, true, false, true] as const;

function matchesAt(at: (k: number) => boolean, start: number, pattern: readonly boolean[]): boolean {
  return pattern.every((isDark, i) => at(start + i) === isDark);
}

function maskBit(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0: return (row + col) % 2 === 0;
    case 1: return row % 2 === 0;
    case 2: return col % 3 === 0;
    case 3: return (row + col) % 3 === 0;
    case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5: return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default: throw new Error(`Unknown QR mask ${mask}`);
  }
}

/**
 * Encodes `text` as UTF-8 bytes into a QR matrix at level M, smallest version 1-10 that fits.
 * `matrix[row][col]` is `true` for a dark module. No quiet zone is included.
 */
export function qrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const version = chooseVersion(bytes.length);
  const codewords = addErrorCorrection(encodeData(bytes, version), version);

  const grid = new QrGrid(version);
  grid.drawFunctionPatterns();
  grid.drawCodewords(codewords);

  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask++) {
    grid.applyMask(mask);
    grid.drawFormatBits(mask);
    const penalty = grid.penalty();
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
    }
    grid.applyMask(mask);
  }
  grid.applyMask(bestMask);
  grid.drawFormatBits(bestMask);
  return grid.modules.map((row) => [...row]);
}

export interface QrSvgOptions {
  /** Pixel size of one module. Default 6. */
  moduleSize?: number;
  /** Light border width in modules. Default 4. */
  quietZone?: number;
}

/** Renders `text` as a standalone SVG: black modules on white, one crisp-edged path. */
export function qrSvg(text: string, options: QrSvgOptions = {}): string {
  const moduleSize = options.moduleSize ?? 6;
  const quietZone = options.quietZone ?? 4;
  if (!(moduleSize > 0)) throw new Error('moduleSize must be positive');
  if (!Number.isInteger(quietZone) || quietZone < 0) throw new Error('quietZone must be a non-negative integer');

  const matrix = qrMatrix(text);
  const units = matrix.length + quietZone * 2;
  const pixels = units * moduleSize;

  // One subpath per horizontal run of dark modules.
  const commands: string[] = [];
  matrix.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (!row[x]) {
        x++;
        continue;
      }
      const start = x;
      while (x < row.length && row[x]) x++;
      const length = x - start;
      commands.push(`M${start + quietZone} ${y + quietZone}h${length}v1h-${length}z`);
    }
  });

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${pixels}" viewBox="0 0 ${units} ${units}" ` +
    `role="img" aria-label="QR code" shape-rendering="crispEdges">` +
    `<rect width="${units}" height="${units}" fill="#ffffff"/>` +
    `<path d="${commands.join('')}" fill="#000000" shape-rendering="crispEdges"/>` +
    `</svg>`
  );
}
