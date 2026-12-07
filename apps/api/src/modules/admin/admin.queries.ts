import { asc, eq, isNotNull } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { organizations, users } from '../../db/schema.js';

export type OrganizationRow = typeof organizations.$inferSelect;
export type OrgUserRow = Pick<typeof users.$inferSelect, 'id' | 'organizationId' | 'name' | 'email' | 'role' | 'isDisabled' | 'totpSecretEnc' | 'lastLoginAt'>;

/** The platform admin's view: every organisation. Never used inside an organisation's request. */
export async function findOrganizations(db: DbOrTx): Promise<OrganizationRow[]> {
  return db.select().from(organizations).orderBy(asc(organizations.name), asc(organizations.id));
}

export async function findOrganization(db: DbOrTx, id: string): Promise<OrganizationRow | undefined> {
  const [row] = await db.select().from(organizations).where(eq(organizations.id, id));
  return row;
}

/** Who belongs to which organisation: names and sign-in facts only, no design content. */
export async function findOrganizationUsers(db: DbOrTx, organizationId?: string): Promise<OrgUserRow[]> {
  return db
    .select({
      id: users.id,
      organizationId: users.organizationId,
      name: users.name,
      email: users.email,
      role: users.role,
      isDisabled: users.isDisabled,
      totpSecretEnc: users.totpSecretEnc,
      lastLoginAt: users.lastLoginAt,
    })
    .from(users)
    .where(organizationId ? eq(users.organizationId, organizationId) : isNotNull(users.organizationId))
    .orderBy(asc(users.createdAt));
}

export async function insertOrganization(db: DbOrTx, row: typeof organizations.$inferInsert): Promise<OrganizationRow> {
  const [inserted] = await db.insert(organizations).values(row).returning();
  if (!inserted) throw new Error('Organisation insert failed');
  return inserted;
}

export async function updateOrganization(db: DbOrTx, id: string, changes: Partial<typeof organizations.$inferInsert>): Promise<OrganizationRow | undefined> {
  const [row] = await db
    .update(organizations)
    .set({ ...changes, updatedAt: new Date() })
    .where(eq(organizations.id, id))
    .returning();
  return row;
}
