import type { AiKeyProvider, AiKeys } from '@thumbdesk/shared';
import { db } from '../../db/client.js';
import { env } from '../../env.js';
import { AppError } from '../../lib/app-error.js';
import { currentContext, currentOrganizationId, requireRole } from '../../lib/request-context.js';
import { openSecret, sealSecret } from '../../lib/secret-box.js';
import { appendAccountEvent } from '../auth/auth.queries.js';
import { currentPrices } from '../credits/credits.service.js';
import { putOwnAiKey } from './ai-keys.cache.js';
import { findOrganizationsWithKeys, findSealedKeys, writeSealedKey, type SealedKeys } from './ai-keys.queries.js';

/*
 * An organisation's own AI keys (docs/09 section 8, question 4). The owner pastes a key once; it
 * is stored sealed (AES-256-GCM) and never sent back, only its last four characters. Work done
 * with it is charged the software fee only (ownKeyPercent of the price table).
 */

function sealingKey(): Buffer {
  if (!env.TOTP_ENCRYPTION_KEY) throw new AppError('INTERNAL', 'Máy chủ chưa đặt TOTP_ENCRYPTION_KEY.');
  return Buffer.from(env.TOTP_ENCRYPTION_KEY, 'base64');
}

function requireAccounts(): void {
  if (env.AUTH_MODE !== 'accounts') throw new AppError('FORBIDDEN', 'Khoá AI riêng chỉ có ở bản nhiều tổ chức.');
}

function sealedOf(row: SealedKeys, provider: AiKeyProvider): string | null {
  return provider === 'anthropic' ? row.anthropicKeyEnc : row.falKeyEnc;
}

/** At start-up, before any agent runs. A key that no longer opens is skipped, not fatal. */
export async function loadAiKeys(): Promise<number> {
  if (env.AUTH_MODE !== 'accounts' || !env.TOTP_ENCRYPTION_KEY) return 0;
  const key = sealingKey();
  let loaded = 0;
  for (const row of await findOrganizationsWithKeys(db)) {
    for (const provider of ['anthropic', 'fal'] as const) {
      const sealed = sealedOf(row, provider);
      if (!sealed) continue;
      try {
        putOwnAiKey(row.id, provider, openSecret(sealed, key).toString('utf8'));
        loaded++;
      } catch {
        console.error(`the ${provider} key of organisation ${row.id} could not be opened; it is ignored`);
      }
    }
  }
  return loaded;
}

/** What the owner sees: which keys are set (last four characters) and the fee. */
export async function readAiKeys(): Promise<AiKeys> {
  requireAccounts();
  requireRole('org_owner');
  const row = await findSealedKeys(db, currentOrganizationId());
  const prices = await currentPrices();
  return { anthropic: row?.anthropicKeyHint ?? null, fal: row?.falKeyHint ?? null, ownKeyPercent: prices.ownKeyPercent };
}

export async function setAiKey(provider: AiKeyProvider, key: string, ip: string | null): Promise<AiKeys> {
  requireAccounts();
  requireRole('org_owner');
  const context = currentContext();
  const organizationId = currentOrganizationId();
  const by = context?.userId ?? 'system';
  if (provider === 'anthropic' && !key.startsWith('sk-ant-')) {
    throw new AppError('VALIDATION_FAILED', 'Khoá Claude bắt đầu bằng sk-ant-. Bạn lấy khoá ở trang API keys của Anthropic.');
  }
  const sealed = sealSecret(Buffer.from(key, 'utf8'), sealingKey());
  const hint = key.slice(-4);
  await db.transaction(async (tx) => {
    await writeSealedKey(tx, organizationId, provider === 'anthropic' ? { anthropicKeyEnc: sealed, anthropicKeyHint: hint } : { falKeyEnc: sealed, falKeyHint: hint }, by);
    await appendAccountEvent(tx, { organizationId, userId: null, actorUserId: context?.userId ?? null, kind: 'ai_key_set', ip, details: { provider, hint } });
  });
  putOwnAiKey(organizationId, provider, key);
  return readAiKeys();
}

export async function removeAiKey(provider: AiKeyProvider, ip: string | null): Promise<AiKeys> {
  requireAccounts();
  requireRole('org_owner');
  const context = currentContext();
  const organizationId = currentOrganizationId();
  await db.transaction(async (tx) => {
    await writeSealedKey(tx, organizationId, provider === 'anthropic' ? { anthropicKeyEnc: null, anthropicKeyHint: null } : { falKeyEnc: null, falKeyHint: null }, context?.userId ?? 'system');
    await appendAccountEvent(tx, { organizationId, userId: null, actorUserId: context?.userId ?? null, kind: 'ai_key_removed', ip, details: { provider } });
  });
  putOwnAiKey(organizationId, provider, null);
  return readAiKeys();
}
