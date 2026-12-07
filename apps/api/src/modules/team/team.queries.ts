import { and, asc, eq } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { inOrg } from '../../db/org-scope.js';
import { users } from '../../db/schema.js';

export type TeamUserRow = typeof users.$inferSelect;

/** Everyone of the organisation asking, owner first. */
export async function findTeamUsers(db: DbOrTx): Promise<TeamUserRow[]> {
  const rows = await db.select().from(users).where(inOrg(users.organizationId)).orderBy(asc(users.name), asc(users.id));
  return [...rows.filter((r) => r.role === 'org_owner'), ...rows.filter((r) => r.role !== 'org_owner')];
}

/** One person of the organisation asking; another organisation's id finds nothing. */
export async function findTeamUser(db: DbOrTx, id: string): Promise<TeamUserRow | undefined> {
  const [row] = await db.select().from(users).where(and(eq(users.id, id), inOrg(users.organizationId)));
  return row;
}
