import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import sharp from 'sharp';
import { AppError } from './app-error.js';

const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;
const FORMATS: Record<string, string> = { jpeg: 'jpg', png: 'png', webp: 'webp' };

type Reply = { status: number; headers: { get(name: string): string | null }; body: ReadableStream<Uint8Array> | null };

/** The network the link import uses: name lookup and one HTTP request without following redirects. */
export type LinkNetwork = {
  lookup(host: string): Promise<string[]>;
  fetch(url: string): Promise<Reply>;
};

const realNetwork: LinkNetwork = {
  async lookup(host) {
    return (await lookup(host, { all: true })).map((a) => a.address);
  },
  fetch: (url) => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.5' } }),
};
let network: LinkNetwork = realNetwork;

/** Tests answer in place of the network; null puts the real one back. */
export function setLinkNetworkForTests(replacement: LinkNetwork | null): void {
  network = replacement ?? realNetwork;
}

function ipv4Parts(address: string): number[] | null {
  const parts = address.split('.').map(Number);
  return parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ? parts : null;
}

/**
 * True for addresses a link must never reach from the server: this machine, the local
 * network, link-local (cloud metadata), carrier NAT, multicast and reserved ranges.
 */
export function isPrivateAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  const v4 = ipv4Parts(mapped?.[1] ?? address);
  if (v4) {
    const [a = 0, b = 0] = v4;
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19));
  }
  const v6 = address.toLowerCase();
  return v6 === '::' || v6 === '::1' || v6.startsWith('fc') || v6.startsWith('fd') || /^fe[89ab]/.test(v6) || v6.startsWith('ff') || v6.startsWith('64:ff9b:');
}

/** Refuses a link the server must not open; returns it parsed. */
async function checkLink(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AppError('VALIDATION_FAILED', 'Link không hợp lệ. Bạn dán link đầy đủ, bắt đầu bằng https://');
  }
  if (url.protocol !== 'https:') throw new AppError('VALIDATION_FAILED', 'Chỉ nhận link https://');
  if (url.username || url.password) throw new AppError('VALIDATION_FAILED', 'Link không được chứa tên đăng nhập hay mật khẩu.');
  if (url.port && url.port !== '443') throw new AppError('VALIDATION_FAILED', 'Chỉ nhận link ở cổng mặc định của https.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new AppError('VALIDATION_FAILED', 'Link trỏ vào máy nội bộ. Chỉ nhận ảnh trên Internet.');
  }
  let addresses: string[];
  try {
    addresses = isIP(host) ? [host] : await network.lookup(host);
  } catch {
    throw new AppError('NOT_FOUND', `Không tìm thấy máy chủ ${host}. Bạn kiểm tra lại link.`);
  }
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
    throw new AppError('VALIDATION_FAILED', 'Link trỏ vào máy nội bộ. Chỉ nhận ảnh trên Internet.');
  }
  return url;
}

/** Reads at most maxBytes, so a huge file is refused before it is all downloaded. */
async function readCapped(body: ReadableStream<Uint8Array>, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new AppError('FILE_TOO_LARGE', `Ảnh quá lớn. Tối đa ${Math.round(maxBytes / 1024 / 1024)} MB mỗi ảnh`);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

/** A readable file name from the link's last path part, with the extension of the real format. */
function nameFrom(url: URL, format: string): string {
  const last = url.pathname.split('/').filter(Boolean).at(-1) ?? '';
  let decoded = last;
  try {
    decoded = decodeURIComponent(last);
  } catch {
    // Keep the raw part.
  }
  const stem = decoded.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[^\p{L}\p{N} ._-]+/gu, '-').replace(/^[-. ]+|[-. ]+$/g, '').slice(0, 80) || url.hostname;
  return `${stem}.${FORMATS[format] ?? format}`;
}

export type LinkImage = { data: Buffer; fileName: string; url: string };

/**
 * Downloads one picture from a public https link (docs/03 §source images). Only addresses on
 * the Internet are opened, every redirect is checked again, the size is capped while reading
 * and the bytes must be a JPG, PNG or WebP whatever the server calls them. The name lookup and
 * the connection are separate steps, so a host that changes its answer in between is not
 * caught; this is an internal tool, and the server never sends credentials with the request.
 */
export async function fetchLinkImage(raw: string, maxBytes: number): Promise<LinkImage> {
  let url = await checkLink(raw.trim());
  let reply: Reply;
  for (let hop = 0; ; hop += 1) {
    try {
      reply = await network.fetch(url.toString());
    } catch {
      throw new AppError('AGENT_FAILED', `Không tải được ảnh từ ${url.hostname}. Bạn kiểm tra mạng hoặc link rồi thử lại.`);
    }
    if (reply.status < 300 || reply.status >= 400) break;
    const location = reply.headers.get('location');
    if (!location || hop >= MAX_REDIRECTS) throw new AppError('VALIDATION_FAILED', 'Link chuyển hướng quá nhiều lần.');
    url = await checkLink(new URL(location, url).toString());
  }
  if (reply.status === 401 || reply.status === 403) throw new AppError('VALIDATION_FAILED', 'Máy chủ không cho tải ảnh này (cần đăng nhập hoặc link đã hết hạn). Bạn tải ảnh về máy rồi thêm từ máy.');
  if (reply.status === 404) throw new AppError('NOT_FOUND', 'Không có ảnh ở link này. Bạn kiểm tra lại link.');
  if (reply.status >= 400 || !reply.body) throw new AppError('AGENT_FAILED', `Máy chủ ${url.hostname} trả lỗi ${reply.status}. Bạn thử lại sau.`);
  const declared = Number(reply.headers.get('content-length') ?? '0');
  if (declared > maxBytes) throw new AppError('FILE_TOO_LARGE', `Ảnh quá lớn. Tối đa ${Math.round(maxBytes / 1024 / 1024)} MB mỗi ảnh`);
  const type = (reply.headers.get('content-type') ?? '').toLowerCase();
  if (type.startsWith('text/html')) {
    throw new AppError('VALIDATION_FAILED', 'Link này là một trang web, không phải ảnh. Bạn mở ảnh, bấm chuột phải, chọn "Copy image address" rồi dán link đó.');
  }
  const data = await readCapped(reply.body, maxBytes);
  let format = '';
  try {
    format = (await sharp(data).metadata()).format ?? '';
  } catch {
    // Not a picture; refused below.
  }
  if (!FORMATS[format]) throw new AppError('UNSUPPORTED_FILE', 'Link không phải ảnh JPG, PNG hay WebP.');
  return { data, fileName: nameFrom(url, format), url: url.toString() };
}
