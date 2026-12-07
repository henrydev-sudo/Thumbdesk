import { randomInt } from 'node:crypto';
import { hash, verify, type Options } from '@node-rs/argon2';

/**
 * Argon2id with m = 64 MB, t = 3, p = 1 (docs/09 section 3, DIGINOVATE security level 1).
 * Never log a password or its hash.
 */
export const ARGON2_OPTIONS: Options = { algorithm: 2, memoryCost: 64 * 1024, timeCost: 3, parallelism: 1 };

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

// A hash of a random string, so a sign-in with an unknown email costs the same time as one with a known email.
let dummyHash: Promise<string> | null = null;

/** False for a missing hash too, after the same work as a real check. */
export async function verifyPassword(passwordHash: string | null, password: string): Promise<boolean> {
  if (!passwordHash) {
    dummyHash ??= hashPassword(temporaryPassword());
    await verify(await dummyHash, password).catch(() => false);
    return false;
  }
  return verify(passwordHash, password).catch(() => false);
}

/** Letters and digits that cannot be mistaken for each other when read aloud or copied by hand. */
const TEMP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

/**
 * A 16-character temporary password from the system's secure random source. randomInt draws
 * without modulo bias (rejection sampling), so every character is equally likely.
 */
export function temporaryPassword(length = 16): string {
  let out = '';
  for (let i = 0; i < length; i++) out += TEMP_ALPHABET[randomInt(TEMP_ALPHABET.length)];
  return out;
}
