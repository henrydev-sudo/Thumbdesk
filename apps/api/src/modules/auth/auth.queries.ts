import { and, desc, eq, gt, inArray, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { uuidv7 } from '@thumbdesk/shared';
import type { DbOrTx } from '../../db/client.js';
import { accountEvents, authAttempts, organizations, passwordResetTokens, sessions, totpRecoveryCodes, users } from '../../db/schema.js';

export type UserRow = typeof users.$inferSelect;
export type OrganizationRow = typeof organizations.$inferSelect;
export type UserWithOrg = { user: UserRow; organization: OrganizationRow | null };

export async function findUserByEmail(db: DbOrTx, email: string): Promise<UserWithOrg | null> {
  const [row] = await db.select({ user: users, organization: organizations }).from(users).leftJoin(organizations, eq(users.organizationId, organizations.id)).where(eq(users.email, email));
  return row ?? null;
}

export async function findUserById(db: DbOrTx, id: string): Promise<UserWithOrg | null> {
  const [row] = await db.select({ user: users, organization: organizations }).from(users).leftJoin(organizations, eq(users.organizationId, organizations.id)).where(eq(users.id, id));
  return row ?? null;
}

export async function insertUser(db: DbOrTx, values: typeof users.$inferInsert): Promise<void> {
  await db.insert(users).values(values);
}

export async function updateUser(db: DbOrTx, id: string, changes: Partial<Omit<UserRow, 'id' | 'createdAt'>>, by: string): Promise<void> {
  await db.update(users).set({ ...changes, updatedAt: new Date(), updatedBy: by }).where(eq(users.id, id));
}

export async function insertSession(db: DbOrTx, values: { userId: string; tokenHash: string; expiresAt: Date; previousLoginAt: Date | null; ip: string | null; userAgent: string | null }): Promise<string> {
  const id = uuidv7();
  const now = new Date();
  await db.insert(sessions).values({ id, ...values, lastSeenAt: now, updatedBy: values.userId });
  return id;
}

export type ActiveSession = { session: typeof sessions.$inferSelect } & UserWithOrg;

/** A session that is not revoked, not past its end and used within the idle time. */
export async function findActiveSession(db: DbOrTx, tokenHash: string, idleSince: Date, now: Date): Promise<ActiveSession | null> {
  const [row] = await db
    .select({ session: sessions, user: users, organization: organizations })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .leftJoin(organizations, eq(users.organizationId, organizations.id))
    .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt), gt(sessions.expiresAt, now), gt(sessions.lastSeenAt, idleSince)));
  return row ?? null;
}

export async function touchSession(db: DbOrTx, id: string, now: Date): Promise<void> {
  await db.update(sessions).set({ lastSeenAt: now, updatedAt: now }).where(eq(sessions.id, id));
}

export async function revokeSession(db: DbOrTx, id: string, by: string): Promise<void> {
  const now = new Date();
  await db.update(sessions).set({ revokedAt: now, updatedAt: now, updatedBy: by }).where(and(eq(sessions.id, id), isNull(sessions.revokedAt)));
}

/** Ends every session of the account, except `keepId` when given. */
export async function revokeUserSessions(db: DbOrTx, userId: string, by: string, keepId?: string): Promise<void> {
  const now = new Date();
  await db
    .update(sessions)
    .set({ revokedAt: now, updatedAt: now, updatedBy: by })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt), keepId ? ne(sessions.id, keepId) : undefined));
}

export type AttemptLimit = { threshold: number; baseLockMs: number; maxLockMs: number; windowMs: number };

/**
 * Counts one attempt before the password is checked, in one statement, so parallel attempts
 * cannot all slip past the limit. From the threshold on, each attempt locks the key, the
 * wait doubling each time. Returns null while the key is locked (nothing counted).
 */
export async function reserveAttempt(db: DbOrTx, key: string, limit: AttemptLimit, now: Date): Promise<{ failures: number } | null> {
  const at = sql`${now.toISOString()}::timestamptz`;
  const windowStart = sql`${new Date(now.getTime() - limit.windowMs).toISOString()}::timestamptz`;
  const failures = sql`CASE WHEN ${authAttempts.lastFailureAt} IS NULL OR ${authAttempts.lastFailureAt} < ${windowStart} THEN 1 ELSE ${authAttempts.failures} + 1 END`;
  const lockFor = (count: SQL) =>
    sql`CASE WHEN ${count} >= ${limit.threshold}::int THEN ${at} + make_interval(secs => LEAST(${limit.maxLockMs}::float8, ${limit.baseLockMs}::float8 * power(2, (${count} - ${limit.threshold}::int)::float8)) / 1000) ELSE NULL END`;
  const rows = await db
    .insert(authAttempts)
    .values({ id: uuidv7(), key, failures: 1, lastFailureAt: now, lockedUntil: limit.threshold <= 1 ? new Date(now.getTime() + limit.baseLockMs) : null, updatedBy: 'system' })
    .onConflictDoUpdate({
      target: authAttempts.key,
      set: { failures, lastFailureAt: now, lockedUntil: lockFor(failures), updatedAt: now },
      setWhere: sql`${authAttempts.lockedUntil} IS NULL OR ${authAttempts.lockedUntil} <= ${at}`,
    })
    .returning({ failures: authAttempts.failures });
  return rows[0] ?? null;
}

export async function lockedUntil(db: DbOrTx, key: string): Promise<Date | null> {
  const [row] = await db.select({ lockedUntil: authAttempts.lockedUntil }).from(authAttempts).where(eq(authAttempts.key, key));
  return row?.lockedUntil ?? null;
}

/** A full sign-in: the counter for the email starts again. */
export async function clearAttempts(db: DbOrTx, key: string): Promise<void> {
  await db.update(authAttempts).set({ failures: 0, lockedUntil: null, lastFailureAt: null, updatedAt: new Date() }).where(eq(authAttempts.key, key));
}

/** Gives back the attempt reserved for a check that passed, without lifting a lock. */
export async function returnAttempt(db: DbOrTx, key: string): Promise<void> {
  await db
    .update(authAttempts)
    .set({ failures: sql`GREATEST(${authAttempts.failures} - 1, 0)`, updatedAt: new Date() })
    .where(eq(authAttempts.key, key));
}

export type AccountEventInput = {
  organizationId: string | null;
  userId: string | null;
  actorUserId: string | null;
  kind: string;
  ip: string | null;
  details?: Record<string, string | number | boolean | null>;
};

export async function appendAccountEvent(db: DbOrTx, event: AccountEventInput): Promise<void> {
  await db.insert(accountEvents).values({ id: uuidv7(), ...event, details: event.details ?? {}, updatedBy: event.actorUserId ?? 'system' });
}

export async function accountEventsSince(db: DbOrTx, userId: string, kinds: readonly string[], since: Date | null): Promise<Array<typeof accountEvents.$inferSelect>> {
  return db
    .select()
    .from(accountEvents)
    .where(and(eq(accountEvents.userId, userId), inArray(accountEvents.kind, [...kinds]), since ? gt(accountEvents.createdAt, since) : undefined))
    .orderBy(desc(accountEvents.createdAt))
    .limit(50);
}

/** Replaces the account's recovery codes with a new set. */
export async function replaceRecoveryCodes(db: DbOrTx, userId: string, hashes: string[], by: string): Promise<void> {
  const now = new Date();
  await db.update(totpRecoveryCodes).set({ replacedAt: now, updatedAt: now, updatedBy: by }).where(and(eq(totpRecoveryCodes.userId, userId), isNull(totpRecoveryCodes.replacedAt)));
  if (hashes.length > 0) await db.insert(totpRecoveryCodes).values(hashes.map((codeHash) => ({ id: uuidv7(), userId, codeHash, updatedBy: by })));
}

/** Marks an unused code as used; false when there is none with that hash. */
export async function useRecoveryCode(db: DbOrTx, userId: string, codeHash: string): Promise<boolean> {
  const now = new Date();
  const rows = await db
    .update(totpRecoveryCodes)
    .set({ usedAt: now, updatedAt: now, updatedBy: userId })
    .where(and(eq(totpRecoveryCodes.userId, userId), eq(totpRecoveryCodes.codeHash, codeHash), isNull(totpRecoveryCodes.usedAt), isNull(totpRecoveryCodes.replacedAt)))
    .returning({ id: totpRecoveryCodes.id });
  return rows.length > 0;
}

export async function countRecoveryCodesLeft(db: DbOrTx, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(totpRecoveryCodes)
    .where(and(eq(totpRecoveryCodes.userId, userId), isNull(totpRecoveryCodes.usedAt), isNull(totpRecoveryCodes.replacedAt)));
  return row?.n ?? 0;
}

/** Records the step a code was accepted for; false when the same or a later step was already used. */
export async function claimTotpStep(db: DbOrTx, userId: string, step: number): Promise<boolean> {
  const rows = await db
    .update(users)
    .set({ totpLastStep: step, updatedAt: new Date() })
    .where(and(eq(users.id, userId), sql`(${users.totpLastStep} IS NULL OR ${users.totpLastStep} < ${step})`))
    .returning({ id: users.id });
  return rows.length > 0;
}

/** A password reset link: a newer one ends the person's older unused links. */
export async function insertResetToken(db: DbOrTx, values: { userId: string; tokenHash: string; expiresAt: Date; ip: string | null }, now: Date): Promise<void> {
  await db
    .update(passwordResetTokens)
    .set({ usedAt: now, updatedAt: now, updatedBy: 'system' })
    .where(and(eq(passwordResetTokens.userId, values.userId), isNull(passwordResetTokens.usedAt)));
  await db.insert(passwordResetTokens).values({ id: uuidv7(), ...values, updatedBy: 'system' });
}

/** Uses a reset link once: marks it used and returns its person, or null if it is unknown, used or old. */
export async function claimResetToken(db: DbOrTx, tokenHash: string, now: Date): Promise<string | null> {
  const rows = await db
    .update(passwordResetTokens)
    .set({ usedAt: now, updatedAt: now, updatedBy: 'system' })
    .where(and(eq(passwordResetTokens.tokenHash, tokenHash), isNull(passwordResetTokens.usedAt), gt(passwordResetTokens.expiresAt, now)))
    .returning({ userId: passwordResetTokens.userId });
  return rows[0]?.userId ?? null;
}
