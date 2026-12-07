import { uuidv7, type CreateOrganizationRequest, type GrantCreditsRequest, type CreateOrganizationResult, type OrganizationSummary, type TemporaryPassword } from '@thumbdesk/shared';
import { db } from '../../db/client.js';
import { AppError, notFound } from '../../lib/app-error.js';
import { requireRole } from '../../lib/request-context.js';
import { appendAccountEvent, findUserByEmail } from '../auth/auth.queries.js';
import { createAccount, issueTemporaryPassword, TEMP_PASSWORD_TTL_MS, type ClientInfo } from '../auth/auth.service.js';
import { grantCredits } from '../credits/credits.service.js';
import { organizationBalances } from '../credits/credits.queries.js';
import { findOrganization, findOrganizations, findOrganizationUsers, insertOrganization, updateOrganization, type OrganizationRow, type OrgUserRow } from './admin.queries.js';

function summarise(org: OrganizationRow, people: OrgUserRow[], balances: Map<string, number>): OrganizationSummary {
  const own = people.filter((p) => p.organizationId === org.id);
  const owner = own.find((p) => p.role === 'org_owner') ?? null;
  const lastLogins = own.map((p) => p.lastLoginAt?.getTime() ?? 0).filter((t) => t > 0);
  return {
    id: org.id,
    name: org.name,
    status: org.status,
    plan: org.plan,
    createdAt: org.createdAt.toISOString(),
    owner: owner
      ? { id: owner.id, name: owner.name, email: owner.email, isDisabled: owner.isDisabled, hasTotp: Boolean(owner.totpSecretEnc), lastLoginAt: owner.lastLoginAt?.toISOString() ?? null }
      : null,
    memberCount: own.length,
    lastActiveAt: lastLogins.length ? new Date(Math.max(...lastLogins)).toISOString() : null,
    balanceMc: balances.get(org.id) ?? 0,
  };
}

async function summaryOf(id: string): Promise<OrganizationSummary> {
  const org = await findOrganization(db, id);
  if (!org) throw notFound('Organisation');
  const [people, balances] = await Promise.all([findOrganizationUsers(db, id), organizationBalances(db)]);
  return summarise(org, people, balances);
}

export async function listOrganizations(): Promise<OrganizationSummary[]> {
  requireRole('platform_admin');
  const [orgs, people, balances] = await Promise.all([findOrganizations(db), findOrganizationUsers(db), organizationBalances(db)]);
  return orgs.map((o) => summarise(o, people, balances));
}

/** A new customer: the organisation and its owner, who signs in with a temporary password. */
export async function createOrganization(input: CreateOrganizationRequest, client: ClientInfo): Promise<CreateOrganizationResult> {
  const { userId } = requireRole('platform_admin');
  // Checked first, so a taken email leaves no organisation without an owner behind.
  if (await findUserByEmail(db, input.ownerEmail)) throw new AppError('CONFLICT', 'Email này đã có tài khoản.');
  const org = await insertOrganization(db, { id: uuidv7(), name: input.name, updatedBy: userId });
  await appendAccountEvent(db, { organizationId: org.id, userId: null, actorUserId: userId, kind: 'organization_created', ip: client.ip, details: { name: input.name } });
  const made = await createAccount({ name: input.ownerName, email: input.ownerEmail, role: 'org_owner', organizationId: org.id }, userId, client);
  return {
    organization: await summaryOf(org.id),
    owner: { userId: made.account.id, email: input.ownerEmail, temporaryPassword: made.temporaryPassword, expiresAt: new Date(Date.now() + TEMP_PASSWORD_TTL_MS).toISOString() },
  };
}

/** Rename, suspend or reopen. A suspended organisation's people are signed out at their next request. */
export async function changeOrganization(id: string, changes: { name?: string | undefined; status?: 'active' | 'suspended' | undefined }, client: ClientInfo): Promise<OrganizationSummary> {
  const { userId } = requireRole('platform_admin');
  const before = await findOrganization(db, id);
  if (!before) throw notFound('Organisation');
  await updateOrganization(db, id, { ...(changes.name ? { name: changes.name } : {}), ...(changes.status ? { status: changes.status } : {}), updatedBy: userId });
  if (changes.status && changes.status !== before.status) {
    await appendAccountEvent(db, { organizationId: id, userId: null, actorUserId: userId, kind: changes.status === 'suspended' ? 'organization_suspended' : 'organization_reopened', ip: client.ip });
  }
  return summaryOf(id);
}

/** The owner lost their password or phone: a new temporary password, given to them in person. */
export async function resetOwnerPassword(organizationId: string, resetTotp: boolean, client: ClientInfo): Promise<TemporaryPassword> {
  const { userId } = requireRole('platform_admin');
  const owner = (await findOrganizationUsers(db, organizationId)).find((p) => p.role === 'org_owner');
  if (!owner?.email) throw notFound('Owner');
  const password = await issueTemporaryPassword(owner.id, userId, { resetTotp }, client);
  return { userId: owner.id, email: owner.email, temporaryPassword: password, expiresAt: new Date(Date.now() + TEMP_PASSWORD_TTL_MS).toISOString() };
}

/** Credits bought by bank transfer, or a correction with its reason (docs/09 section 4.2). */
export async function addOrganizationCredits(organizationId: string, request: GrantCreditsRequest): Promise<OrganizationSummary> {
  requireRole('platform_admin');
  if (!(await findOrganization(db, organizationId))) throw notFound('Organisation');
  await grantCredits(organizationId, request);
  return summaryOf(organizationId);
}
