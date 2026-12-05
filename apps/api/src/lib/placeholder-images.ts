import sharp from 'sharp';

/**
 * Placeholder pictures for the fictional Garage Zero seed and for fake agents.
 * Drawn as SVG and rasterised with sharp. No real logos or faces (docs/01-product-spec.md §7).
 */

function escapeXml(text: string): string {
  return text.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c] ?? c);
}

async function svgToJpeg(svg: string): Promise<Buffer> {
  return sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer();
}

export async function barnPhoto(tone: { sky: string; wall: string; floor: string }): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${tone.sky}"/><stop offset="1" stop-color="#111418"/></linearGradient>
    <radialGradient id="light" cx="0.7" cy="0.25" r="0.6"><stop offset="0" stop-color="#ffffff" stop-opacity="0.35"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="1600" height="900" fill="url(#sky)"/>
  <polygon points="0,260 800,40 1600,260 1600,900 0,900" fill="${tone.wall}"/>
  ${Array.from({ length: 16 }, (_, i) => `<rect x="${i * 100}" y="200" width="6" height="700" fill="#000" opacity="0.25"/>`).join('')}
  <rect x="980" y="180" width="360" height="520" fill="#000" opacity="0.35"/>
  <rect y="690" width="1600" height="210" fill="${tone.floor}"/>
  <rect width="1600" height="900" fill="url(#light)"/>
</svg>`;
  return svgToJpeg(svg);
}

export async function truckPhoto(body: string): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="900" viewBox="0 0 1400 900">
  <rect width="1400" height="900" fill="#5c6670"/>
  <rect y="640" width="1400" height="260" fill="#3b3f44"/>
  <path d="M180 620 C200 520 260 470 360 450 L470 330 C500 300 540 290 590 290 L860 290 C920 290 960 310 990 350 L1080 470 C1160 480 1220 520 1230 600 L1230 660 L180 660 Z" fill="${body}"/>
  <rect x="520" y="320" width="200" height="120" rx="12" fill="#9fb6c8" opacity="0.8"/>
  <rect x="740" y="320" width="200" height="120" rx="12" fill="#9fb6c8" opacity="0.8"/>
  <circle cx="400" cy="670" r="90" fill="#1b1d20"/><circle cx="400" cy="670" r="40" fill="#777"/>
  <circle cx="1030" cy="670" r="90" fill="#1b1d20"/><circle cx="1030" cy="670" r="40" fill="#777"/>
  <ellipse cx="160" cy="610" rx="90" ry="40" fill="#d8d8d8" opacity="0.55"/>
  <ellipse cx="90" cy="570" rx="70" ry="35" fill="#e8e8e8" opacity="0.4"/>
</svg>`;
  return svgToJpeg(svg);
}

export async function mechanicPhoto(shirt: string): Promise<Buffer> {
  // A stylised figure, not a real face.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1300" viewBox="0 0 1000 1300">
  <rect width="1000" height="1300" fill="#6d7680"/>
  <path d="M150 1300 C160 980 300 860 500 860 C700 860 840 980 850 1300 Z" fill="${shirt}"/>
  <rect x="430" y="740" width="140" height="160" fill="#c99a74"/>
  <ellipse cx="500" cy="560" rx="230" ry="270" fill="#d6a77f"/>
  <path d="M270 470 C280 300 380 250 500 250 C620 250 720 300 730 470 C660 400 560 380 500 380 C440 380 340 400 270 470 Z" fill="#3b2a20"/>
  <ellipse cx="420" cy="560" rx="38" ry="46" fill="#fff"/><ellipse cx="580" cy="560" rx="38" ry="46" fill="#fff"/>
  <circle cx="426" cy="566" r="18" fill="#222"/><circle cx="586" cy="566" r="18" fill="#222"/>
  <path d="M360 480 L460 500" stroke="#3b2a20" stroke-width="16" stroke-linecap="round"/>
  <path d="M540 500 L640 480" stroke="#3b2a20" stroke-width="16" stroke-linecap="round"/>
  <ellipse cx="500" cy="720" rx="55" ry="65" fill="#5a2a22"/>
</svg>`;
  return svgToJpeg(svg);
}

/** A flat thumbnail with a big word, for benchmarks and idea references. */
export async function thumbnailCard(background: string, word: string): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
  <rect width="1280" height="720" fill="${background}"/>
  <rect y="512" width="1280" height="208" fill="#000" opacity="0.28"/>
  <circle cx="272" cy="420" r="120" fill="#fff" opacity="0.24"/>
  <path d="M80 720 C80 576 160 488 272 488 C384 488 464 576 464 720 Z" fill="#fff" opacity="0.24"/>
  <path d="M608 592 C624 520 672 480 736 464 L816 384 C840 360 864 352 896 352 L1056 352 C1096 352 1128 368 1152 400 L1216 480 C1248 488 1264 512 1264 544 L1264 592 Z" fill="#000" opacity="0.5"/>
  <text x="64" y="190" font-family="Anton, Impact, 'DejaVu Sans', sans-serif" font-weight="800" font-size="140" fill="#fff" stroke="#000" stroke-width="6" paint-order="stroke">${escapeXml(word.toUpperCase())}</text>
</svg>`;
  return svgToJpeg(svg);
}

/**
 * Fake cut-out mask: white where the subject is, transparent elsewhere (PNG with alpha).
 * The real Cutout agent replaces this with a background-removal model.
 */
export async function subjectMask(width: number, height: number, shape: 'person' | 'object'): Promise<Buffer> {
  const body =
    shape === 'person'
      ? `<ellipse cx="${width / 2}" cy="${height * 0.43}" rx="${width * 0.26}" ry="${height * 0.24}" fill="#fff"/>
         <rect x="${width * 0.42}" y="${height * 0.55}" width="${width * 0.16}" height="${height * 0.15}" fill="#fff"/>
         <path d="M${width * 0.14} ${height} C${width * 0.16} ${height * 0.75} ${width * 0.3} ${height * 0.66} ${width / 2} ${height * 0.66} C${width * 0.7} ${height * 0.66} ${width * 0.84} ${height * 0.75} ${width * 0.86} ${height} Z" fill="#fff"/>`
      : `<rect x="${width * 0.08}" y="${height * 0.3}" width="${width * 0.84}" height="${height * 0.5}" rx="${height * 0.12}" fill="#fff"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** Applies a mask's alpha to an image: a new file, the original is untouched. */
export async function applyMask(image: Buffer, mask: Buffer): Promise<Buffer> {
  const { width, height } = await sharp(image).metadata();
  if (!width || !height) throw new Error('Cannot read image size');
  const alpha = await sharp(mask).resize(width, height, { fit: 'fill' }).extractChannel('alpha').toBuffer();
  // Two steps: in one pipeline sharp drops the alpha after joining it, and the result has no transparency.
  const opaque = await sharp(image).removeAlpha().png().toBuffer();
  return sharp(opaque).joinChannel(alpha).png().toBuffer();
}
