import { execFile } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentFailure } from '../agent-types.js';
import { NoSubjectError, type ImageProvider } from './image-provider.js';

/**
 * Background removal by a program on this machine instead of an online service. On a Mac
 * the installer builds one from scripts/mac/cutout.swift (Apple's Vision framework: the
 * same subject lifting as in Photos). Nothing leaves the machine and no key is needed.
 *
 * The program is called as `<command> <input png> <output png>` and writes a picture where
 * everything but the subject is transparent. Exit code 5 means it found no subject.
 */

const NO_SUBJECT_EXIT_CODE = 5;
const TIMEOUT_MS = 60 * 1000;

/** Where the Mac installer puts the program. */
export function defaultLocalCutoutCommand(): string {
  return join(homedir(), '.thumbdesk', 'bin', 'thumbdesk-cutout');
}

/** The program to use, or null when there is none on this machine. */
export function findLocalCutout(configured: string | undefined): string | null {
  const command = configured ?? defaultLocalCutoutCommand();
  try {
    accessSync(command, constants.X_OK);
    return command;
  } catch {
    return null;
  }
}

function run(command: string, args: string[]): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: TIMEOUT_MS }, (error, _stdout, stderr) => {
      const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
      resolve({ code, stderr: String(stderr) });
    });
  });
}

export function createLocalCutoutProvider(options: { command: string }): ImageProvider {
  return {
    async subjectMask(image: Buffer): Promise<Buffer> {
      const folder = await mkdtemp(join(tmpdir(), 'thumbdesk-cutout-'));
      try {
        const input = join(folder, 'in.png');
        const output = join(folder, 'out.png');
        await writeFile(input, image);
        const { code, stderr } = await run(options.command, [input, output]);
        if (code === NO_SUBJECT_EXIT_CODE) throw new NoSubjectError();
        if (code !== 0) {
          console.error(`local cut-out failed (exit ${code}): ${stderr.slice(-300).trim()}`);
          throw new AgentFailure('Không tách nền được trên máy này. Bạn chạy lại; nếu vẫn lỗi, bạn tải ảnh PNG nền trong suốt để dùng làm ảnh đã cắt nền.');
        }
        return await readFile(output);
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    },
  };
}
