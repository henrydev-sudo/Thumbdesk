import type { TeamMember, TemporaryPassword } from '@thumbdesk/shared';
import { db } from '../../db/client.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { currentOrganizationId, requireRole } from '../../lib/request-context.js';
import { appendAccountEvent, revokeUserSessions, updateUser } from '../auth/auth.queries.js';
import { createAccount, issueTemporaryPassword, TEMP_PASSWORD_TTL_MS, type ClientInfo } from '../auth/auth.service.js';
import { setAllowance } from '../credits/credits.service.js';
import { memberBalances } from '../credits/credits.queries.js';
import { findTeamUser, findTeamUsers, type TeamUserRow } from './team.queries.js';

function toMember(row: TeamUserRow, youId: string, allowances: Map<string, number>): TeamMember {
  return {
    id: row.id,
    name: row.name,
    initials: row.initials,
    email: row.email,
    role: row.role,
    isDisabled: row.isDisabled,
    mustChangePassword: row.mustChangePassword,
    hasTotp: Boolean(row.totpSecretEnc),
    lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    isYou: row.id === youId,
    hasCreditLimit: row.hasCreditLimit,
    allowanceMc: row.hasCreditLimit ? (allowances.get(row.id) ?? 0) : null,
    monthlyAllowanceMc: row.hasCreditLimit ? row.monthlyAllowanceMc : null,
  };
}

async function allowancesOf(): Promise<Map<string, number>> {
  return memberBalances(db, currentOrganizationId());
}

function issued(userId: string, email: string, temporaryPassword: string): TemporaryPassword {
  return { userId, email, temporaryPassword, expiresAt: new Date(Date.now() + TEMP_PASSWORD_TTL_MS).toISOString() };
}

/**
 * A member the owner may act on: in the same organisation, not the owner's own account (that
 * is the Account page) and not another owner (the platform admin resets owners).
 */
async function staffMember(id: string, youId: string): Promise<TeamUserRow> {
  const row = await findTeamUser(db, id);
  if (!row) throw notFound('Member');
  if (row.id === youId) throw new AppError('FORBIDDEN', 'Tài khoản của bạn được đổi ở trang Account.');
  if (row.role !== 'member') throw new AppError('FORBIDDEN', 'Chỉ đổi được tài khoản nhân viên. Chủ tổ chức nhờ DIGINOVATE đặt lại.');
  return row;
}

export async function listTeam(): Promise<TeamMember[]> {
  const { userId } = requireRole('org_owner');
  const [rows, allowances] = await Promise.all([findTeamUsers(db), allowancesOf()]);
  return rows.map((r) => toMember(r, userId, allowances));
}

export async function addMember(input: { name: string; email: string }, client: ClientInfo): Promise<{ member: TeamMember; password: TemporaryPassword }> {
  const { userId } = requireRole('org_owner');
  const made = await createAccount({ name: input.name, email: input.email, role: 'member', organizationId: currentOrganizationId() }, userId, client);
  const row = await findTeamUser(db, made.account.id);
  if (!row) throw new AppError('INTERNAL', 'The new member could not be read back');
  return { member: toMember(row, userId, new Map()), password: issued(row.id, input.email, made.temporaryPassword) };
}

/** Locking ends every session of the member at once; unlocking lets them sign in again. */
export async function setMemberDisabled(id: string, isDisabled: boolean, client: ClientInfo): Promise<TeamMember> {
  const { userId } = requireRole('org_owner');
  const row = await staffMember(id, userId);
  if (row.isDisabled !== isDisabled) {
    await updateUser(db, id, { isDisabled }, userId);
    if (isDisabled) await revokeUserSessions(db, id, userId);
    await appendAccountEvent(db, { organizationId: row.organizationId, userId: id, actorUserId: userId, kind: isDisabled ? 'account_disabled' : 'account_enabled', ip: client.ip });
  }
  const updated = await findTeamUser(db, id);
  if (!updated) throw notFound('Member');
  return toMember(updated, userId, await allowancesOf());
}

/** A member's credit allowance: no limit, or the balance the owner sets (docs/09 section 4.2). */
export async function setMemberAllowance(id: string, limit: { hasLimit: false } | { hasLimit: true; balanceMc: number; isMonthly?: boolean }): Promise<TeamMember> {
  const { userId } = requireRole('org_owner');
  await staffMember(id, userId);
  await setAllowance(id, limit);
  const updated = await findTeamUser(db, id);
  if (!updated) throw notFound('Member');
  return toMember(updated, userId, await allowancesOf());
}

export async function resetMemberPassword(id: string, resetTotp: boolean, client: ClientInfo): Promise<TemporaryPassword> {
  const { userId } = requireRole('org_owner');
  const row = await staffMember(id, userId);
  if (!row.email) throw new AppError('VALIDATION_FAILED', 'This account has no email to sign in with');
  const password = await issueTemporaryPassword(id, userId, { resetTotp }, client);
  return issued(id, row.email, password);
}
