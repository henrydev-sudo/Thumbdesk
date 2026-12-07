import { fork, type ChildProcess } from 'node:child_process';
import sharp from 'sharp';
import { isOrgFontRef, renderFontFamily } from '@thumbdesk/shared';
import { orgFontFile } from './fonts.js';

/**
 * Draws SVG text in the organisations' uploaded fonts (docs/12 #3). librsvg's text layout
 * keeps one font list per drawing thread, read the first time the thread draws text; a font
 * added later is never seen by a thread that already drew. So SVG with an uploaded font is
 * drawn in a child process (font-host-child.ts) that adds all the fonts it needs before it
 * draws anything. When a design needs a font the child does not have, a new child starts with
 * every font so far and the old one ends after its last picture. Text in the bundled fonts
 * is drawn in this process, as before.
 */

export type FontHostRequest = { type: 'fonts'; fonts: Array<{ family: string; path: string }> } | { type: 'raster'; id: number; svg: string };

export type FontHostReply =
  | { type: 'ready' }
  | { type: 'failed'; message: string }
  | { type: 'pixels'; id: number; data: Uint8Array; width: number; height: number; channels: number }
  | { type: 'error'; id: number; message: string };

export type Pixels = { data: Buffer; info: { width: number; height: number; channels: 4 } };

/** SVG drawn with ensureAlpha always has four channels. */
function rgba(width: number, height: number, channels: number): Pixels['info'] {
  if (channels !== 4) throw new Error(`Expected RGBA pixels, got ${channels} channels`);
  return { width, height, channels };
}

type Pending = { resolve: (pixels: Pixels) => void; reject: (error: Error) => void };

/** `refs`: the uploaded fonts (org-font:<file id>) the child has. */
type Host = { child: ChildProcess; refs: Set<string>; ready: Promise<void>; pending: Map<number, Pending>; isRetired: boolean };

let current: Host | null = null;
let nextId = 1;

/** The loader flags this process runs with (tsx), without test-runner or eval flags. */
function loaderArgs(): string[] {
  const out: string[] = [];
  const args = process.execArgv;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if ((arg === '--require' || arg === '--import' || arg === '-r') && args[i + 1]) {
      out.push(arg, args[i + 1] ?? '');
      i += 1;
    } else if (arg.startsWith('--import=') || arg.startsWith('--require=') || arg === '--enable-source-maps') out.push(arg);
  }
  return out;
}

function settle(host: Host): void {
  // Only waiting pictures keep this process alive for the child.
  if (host.pending.size > 0) host.child.channel?.ref();
  else host.child.channel?.unref();
  if (host.isRetired && host.pending.size === 0) host.child.kill();
}

function start(fonts: Array<{ ref: string; path: string }>): Host {
  const child = fork(new URL('./font-host-child.ts', import.meta.url), [], { execArgv: loaderArgs(), serialization: 'advanced', stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  child.unref();
  const host: Host = { child, refs: new Set(fonts.map((f) => f.ref)), ready: Promise.resolve(), pending: new Map(), isRetired: false };
  host.ready = new Promise<void>((resolve, reject) => {
    const onReady = (reply: FontHostReply) => {
      if (reply.type === 'ready') resolve();
      else if (reply.type === 'failed') reject(new Error(`Font host could not add the fonts: ${reply.message}`));
    };
    child.on('message', onReady);
  });
  child.on('message', (reply: FontHostReply) => {
    if (reply.type !== 'pixels' && reply.type !== 'error') return;
    const waiting = host.pending.get(reply.id);
    if (!waiting) return;
    host.pending.delete(reply.id);
    if (reply.type === 'pixels') waiting.resolve({ data: Buffer.from(reply.data.buffer, reply.data.byteOffset, reply.data.byteLength), info: rgba(reply.width, reply.height, reply.channels) });
    else waiting.reject(new Error(reply.message));
    settle(host);
  });
  child.on('exit', () => {
    for (const waiting of host.pending.values()) waiting.reject(new Error('The font host stopped while drawing'));
    host.pending.clear();
    if (current === host) current = null;
  });
  child.send({ type: 'fonts', fonts: fonts.map((f) => ({ family: renderFontFamily(f.ref), path: f.path })) } satisfies FontHostRequest);
  settle(host);
  host.ready.catch(() => undefined);
  return host;
}

/** A host that has every one of `refs`, started anew with all fonts known so far when needed. */
function hostFor(refs: readonly string[]): Host {
  if (current && refs.every((r) => current?.refs.has(r))) return current;
  const known = new Map<string, string>();
  for (const ref of [...(current?.refs ?? []), ...refs]) {
    const path = orgFontFile(ref);
    if (!path) throw new Error(`Font ${ref} was not prepared for the renderer`);
    known.set(ref, path);
  }
  const old = current;
  current = start([...known].map(([ref, path]) => ({ ref, path })));
  if (old) {
    old.isRetired = true;
    settle(old);
  }
  return current;
}

/**
 * The SVG as raw RGBA pixels. `fontFamilies` are the font values its text uses: with an
 * uploaded font among them the SVG is drawn by the font host, otherwise here.
 */
export async function rasterize(svg: string, fontFamilies: Iterable<string>): Promise<Pixels> {
  const uploaded = [...new Set([...fontFamilies].filter(isOrgFontRef))];
  if (uploaded.length === 0) {
    const { data, info } = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data, info: rgba(info.width, info.height, info.channels) };
  }
  const host = hostFor(uploaded);
  const id = nextId++;
  const pixels = new Promise<Pixels>((resolve, reject) => host.pending.set(id, { resolve, reject }));
  settle(host);
  host.child.send({ type: 'raster', id, svg } satisfies FontHostRequest);
  return pixels;
}

process.on('exit', () => current?.child.kill());
