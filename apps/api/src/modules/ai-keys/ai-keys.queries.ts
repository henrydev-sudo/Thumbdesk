import { eq, isNotNull, or } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { organizations } from '../../db/schema.js';

export type SealedKeys = { id: string; anthropicKeyEnc: string | null; anthropicKeyHint: string | null; falKeyEnc: string | null; falKeyHint: string | null };

const sealedColumns = {
  id: organizations.id,
  anthropicKeyEnc: organizations.anthropicKeyEnc,
  anthropicKeyHint: organizations.anthropicKeyHint,
  falKeyEnc: organizations.falKeyEnc,
  falKeyHint: organizations.falKeyHint,
};

export async function findOrganizationsWithKeys(db: DbOrTx): Promise<SealedKeys[]> {
  return db.select(sealedColumns).from(organizations).where(or(isNotNull(organizations.anthropicKeyEnc), isNotNull(organizations.falKeyEnc)));
}

export async function findSealedKeys(db: DbOrTx, organizationId: string): Promise<SealedKeys | null> {
  const [row] = await db.select(sealedColumns).from(organizations).where(eq(organizations.id, organizationId));
  return row ?? null;
}

export async function writeSealedKey(
  db: DbOrTx,
  organizationId: string,
  change: { anthropicKeyEnc: string | null; anthropicKeyHint: string | null } | { falKeyEnc: string | null; falKeyHint: string | null },
  by: string,
): Promise<void> {
  await db.update(organizations).set({ ...change, updatedAt: new Date(), updatedBy: by }).where(eq(organizations.id, organizationId));
}
