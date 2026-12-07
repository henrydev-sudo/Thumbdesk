import { eq } from 'drizzle-orm';
import { emailSchema, uuidv7 } from '@thumbdesk/shared';
import { db, sqlClient } from '../db/client.js';
import { organizations, users } from '../db/schema.js';
import { env } from '../env.js';
import { findUserByEmail } from '../modules/auth/auth.queries.js';
import { createAccount, issueTemporaryPassword } from '../modules/auth/auth.service.js';
import { DIGINOVATE_ORG_ID } from '../plugins/current-user.js';

/**
 * First accounts for AUTH_MODE=accounts, run on the server by the person who operates it.
 * A temporary password is printed once and nowhere else; it must be changed at the first
 * sign-in and stops working after three days.
 */
const HELP = `Usage: pnpm --filter @thumbdesk/api accounts <command>

  admin <email> <name…>               Make a platform admin (runs ThumbDesk, no organisation).
  owner-login <email> [user name]     Give the DIGINOVATE owner (default ${env.DEV_USER_NAME}) an email and a temporary password.
  org <organisation name> -- <owner email> <owner name…>
                                      Make an organisation and its owner.
  reset <email> [--totp]              New temporary password; --totp also removes two-step sign-in.
  list                                Accounts and their organisations.`;

const SCRIPT = { ip: null, userAgent: 'accounts script' };

function email(value: string | undefined): string {
  const parsed = emailSchema.safeParse(value ?? '');
  if (!parsed.success) throw new Error(`Not an email: ${value ?? '(missing)'}`);
  return parsed.data;
}

function printPassword(who: string, password: string): void {
  console.log(`Temporary password for ${who}: ${password}`);
  console.log('Give it to the person directly. It is shown only now, must be changed at the first sign-in and expires in 3 days.');
}

async function run(args: string[]): Promise<void> {
  const [command, ...rest] = args;
  if (command === 'admin') {
    const address = email(rest[0]);
    const name = rest.slice(1).join(' ').trim() || address;
    const { temporaryPassword } = await createAccount({ name, email: address, role: 'platform_admin', organizationId: null }, null, SCRIPT);
    printPassword(address, temporaryPassword);
    return;
  }
  if (command === 'owner-login') {
    const address = email(rest[0]);
    const name = rest.slice(1).join(' ').trim() || env.DEV_USER_NAME;
    const [owner] = await db.select().from(users).where(eq(users.name, name));
    if (owner && owner.organizationId !== DIGINOVATE_ORG_ID) throw new Error(`${name} is not in DIGINOVATE`);
    if (!owner) {
      // A new install in accounts mode: nobody worked in single-user mode before.
      await db.insert(organizations).values({ id: DIGINOVATE_ORG_ID, name: 'DIGINOVATE', updatedBy: 'system' }).onConflictDoNothing();
      const { temporaryPassword } = await createAccount({ name, email: address, role: 'org_owner', organizationId: DIGINOVATE_ORG_ID }, null, SCRIPT);
      printPassword(address, temporaryPassword);
      return;
    }
    const password = await issueTemporaryPassword(owner.id, null, { email: address }, SCRIPT);
    printPassword(address, password);
    return;
  }
  if (command === 'org') {
    const split = rest.indexOf('--');
    if (split < 1) throw new Error('Write the organisation name, then --, then the owner email and name');
    const orgName = rest.slice(0, split).join(' ').trim();
    const address = email(rest[split + 1]);
    const ownerName = rest.slice(split + 2).join(' ').trim() || address;
    const organizationId = uuidv7();
    await db.insert(organizations).values({ id: organizationId, name: orgName, updatedBy: 'system' });
    const { temporaryPassword } = await createAccount({ name: ownerName, email: address, role: 'org_owner', organizationId }, null, SCRIPT);
    console.log(`Organisation ${orgName} made.`);
    printPassword(address, temporaryPassword);
    return;
  }
  if (command === 'reset') {
    const address = email(rest[0]);
    const found = await findUserByEmail(db, address);
    if (!found) throw new Error(`No account with ${address}`);
    const password = await issueTemporaryPassword(found.user.id, null, { resetTotp: rest.includes('--totp') }, SCRIPT);
    printPassword(address, password);
    return;
  }
  if (command === 'list') {
    const rows = await db.select({ name: users.name, email: users.email, role: users.role, isDisabled: users.isDisabled, org: organizations.name }).from(users).leftJoin(organizations, eq(users.organizationId, organizations.id));
    for (const r of rows) console.log([r.org ?? '(platform)', r.role, r.email ?? '(no sign-in)', r.name, r.isDisabled ? 'disabled' : ''].join('\t'));
    return;
  }
  console.log(HELP);
}

try {
  await run(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  await sqlClient.end();
}
