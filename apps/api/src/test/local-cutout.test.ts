/**
 * Background removal by a program on this machine (providers/local-cutout.ts), with a
 * stand-in script in place of the Mac tool built from scripts/mac/cutout.swift.
 */
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AgentFailure } from '../modules/agents/agent-types.js';
import { NoSubjectError } from '../modules/agents/providers/image-provider.js';
import { createLocalCutoutProvider, findLocalCutout } from '../modules/agents/providers/local-cutout.js';

function program(body: string): string {
  const file = join(mkdtempSync(join(tmpdir(), 'thumbdesk-cutout-test-')), 'cutout.sh');
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}

test('the program gets the photo as a file and its output file is the answer', async () => {
  // The stand-in "cuts" by copying: enough to see the bytes travel both ways.
  const provider = createLocalCutoutProvider({ command: program('cp "$1" "$2"') });
  const photo = Buffer.from('not really a png');
  assert.deepEqual(await provider.subjectMask(photo), photo);
});

test('exit code 5 means no subject; any other failure is a message for the user', async () => {
  await assert.rejects(createLocalCutoutProvider({ command: program('exit 5') }).subjectMask(Buffer.from('x')), (e) => e instanceof NoSubjectError);
  await assert.rejects(createLocalCutoutProvider({ command: program('echo broken >&2; exit 6') }).subjectMask(Buffer.from('x')), (e) => e instanceof AgentFailure && /Không tách nền được/.test(e.message));
});

test('the program is found only when it exists and can run', () => {
  assert.equal(findLocalCutout('/nonexistent/thumbdesk-cutout'), null);
  const command = program('exit 0');
  assert.equal(findLocalCutout(command), command);
});
