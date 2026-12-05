import { createReadStream } from 'node:fs';
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import type { Readable } from 'node:stream';
import { uuidv7 } from '@thumbdesk/shared';
import { sha256 } from './hash.js';

/**
 * Content-addressed storage: the key is the sha256 of the bytes, so a stored file can
 * never be overwritten with different content (CLAUDE.md trust rule 1).
 * Swap this class for object storage without touching the rest of the code.
 */
export class Storage {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  private pathFor(key: string): string {
    if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid storage key');
    return join(this.root, key.slice(0, 2), key.slice(2, 4), key);
  }

  async put(data: Buffer): Promise<{ key: string; isNew: boolean }> {
    const key = sha256(data);
    const target = this.pathFor(key);
    if (await this.exists(key)) return { key, isNew: false };
    await mkdir(dirname(target), { recursive: true });
    const temp = `${target}.${uuidv7()}.tmp`;
    await writeFile(temp, data, { flag: 'wx' });
    await rename(temp, target);
    return { key, isNew: true };
  }

  async exists(key: string): Promise<boolean> {
    try {
      await access(this.pathFor(key));
      return true;
    } catch {
      return false;
    }
  }

  async get(key: string): Promise<Buffer> {
    return readFile(this.pathFor(key));
  }

  stream(key: string): Readable {
    return createReadStream(this.pathFor(key));
  }
}
