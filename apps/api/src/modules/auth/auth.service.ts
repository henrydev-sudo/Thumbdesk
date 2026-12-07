import { createHash, randomBytes, randomInt } from 'node:crypto';
import { roleNeedsTotp, uuidv7, type Account, type AccountRole, type AccountNotice, type ChangePasswordRequest, type LoginRequest, type LoginResult, type SessionInfo, type TotpEnableResult, type TotpSetup } from '@thumbdesk/shared';
import { db } from '../../db/client.js';
import { env } from '../../env.js';
import { AppError } from '../../lib/app-error.js';
import { hashPassword, temporaryPassword, verifyPassword } from '../../lib/passwords.js';
import { qrSvg } from '../../lib/qr-code.js';
import { parseSmtpUrl, sendMail } from '../../lib/smtp.js';
import { openSecret, sealSecret } from '../../lib/secret-box.js';
import { base32Encode, matchTotp, newTotpSecret, otpauthUri } from '../../lib/totp.js';
import {
  accountEventsSince,
  appendAccountEvent,
  claimResetToken,
  insertResetToken,
  claimTotpStep,
  clearAttempts,
  countRecoveryCodesLeft,
  findActiveSession,
  findUserByEmail,
  findUserById,
  insertUser,
  insertSession,
  lockedUntil,
  replaceRecoveryCodes,
  reserveAttempt,
  returnAttempt,
  revokeSession,
  revokeUserSessions,
  touchSession,
  updateUser,
  useRecoveryCode,
  type ActiveSession,
  type AttemptLimit,
  type UserWithOrg,
} from './auth.queries.js';

export const SESSION_COOKIE = 'td_session';
const ISSUER = 'ThumbDesk';
const HOUR = 60 * 60 * 1000;

/** Five wrong tries for one email lock it for 30 s, then 1 min, 2 min… up to an hour (docs/09 section 3). */
const EMAIL_LIMIT: AttemptLimit = { threshold: 5, baseLockMs: 30_000, maxLockMs: HOUR, windowMs: 24 * HOUR };
/** One address may try more emails (an office shares one), with the same doubling wait. */
const IP_LIMIT: AttemptLimit = { threshold: 20, baseLockMs: 30_000, maxLockMs: HOUR, windowMs: 24 * HOUR };
/** A temporary password stops working after three days. */
export const TEMP_PASSWORD_TTL_MS = 72 * HOUR;
const RECOVERY_CODE_COUNT = 10;
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export type ClientInfo = { ip: string | null; userAgent: string | null };

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function totpKey(): Buffer {
  if (!env.TOTP_ENCRYPTION_KEY) throw new AppError('INTERNAL', 'Máy chủ chưa đặt TOTP_ENCRYPTION_KEY.');
  return Buffer.from(env.TOTP_ENCRYPTION_KEY, 'base64');
}

function requireAccounts(): void {
  if (env.AUTH_MODE !== 'accounts') throw new AppError('FORBIDDEN', 'Bản này dùng một tài khoản, không cần đăng nhập.');
}

function normaliseRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function newRecoveryCode(): string {
  let raw = '';
  for (let i = 0; i < 10; i++) raw += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
}

export function needsSetup(user: UserWithOrg['user']): { mustChangePassword: boolean; needsTotpSetup: boolean } {
  return { mustChangePassword: user.mustChangePassword, needsTotpSetup: env.AUTH_MODE === 'accounts' && roleNeedsTotp(user.role) && !user.totpSecretEnc };
}

export async function toAccount({ user, organization }: UserWithOrg): Promise<Account> {
  const setup = needsSetup(user);
  return {
    id: user.id,
    name: user.name,
    initials: user.initials,
    email: user.email,
    role: user.role,
    organization: organization ? { id: organization.id, name: organization.name } : null,
    hasTotp: Boolean(user.totpSecretEnc),
    ...setup,
    recoveryCodesLeft: user.totpSecretEnc ? await countRecoveryCodesLeft(db, user.id) : 0,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
  };
}

async function tooMany(key: string): Promise<AppError> {
  const until = await lockedUntil(db, key);
  const seconds = until ? Math.max(1, Math.ceil((until.getTime() - Date.now()) / 1000)) : 30;
  const wait = seconds >= 120 ? `${Math.ceil(seconds / 60)} phút` : `${seconds} giây`;
  return new AppError('TOO_MANY_ATTEMPTS', `Đăng nhập sai nhiều lần. Bạn chờ ${wait} rồi thử lại.`, { retryAfterSeconds: seconds });
}

/** Counts the attempt against the email and the address; throws while either is locked. */
async function reserve(email: string, ip: string | null): Promise<void> {
  const now = new Date();
  if (!(await reserveAttempt(db, `email:${email}`, EMAIL_LIMIT, now))) throw await tooMany(`email:${email}`);
  if (ip && !(await reserveAttempt(db, `ip:${ip}`, IP_LIMIT, now))) {
    await returnAttempt(db, `email:${email}`);
    throw await tooMany(`ip:${ip}`);
  }
}

async function giveBack(email: string, ip: string | null): Promise<void> {
  await returnAttempt(db, `email:${email}`);
  if (ip) await returnAttempt(db, `ip:${ip}`);
}

/** Checks a 6-digit code or a recovery code; a code is accepted once. */
async function checkSecondFactor(found: UserWithOrg, code: string, client: ClientInfo): Promise<boolean> {
  const { user } = found;
  if (!user.totpSecretEnc) return false;
  if (/^\d{6}$/.test(code)) {
    const step = matchTotp(openSecret(user.totpSecretEnc, totpKey()), code, Date.now(), user.totpLastStep);
    return step !== null && (await claimTotpStep(db, user.id, step));
  }
  const isUsed = await useRecoveryCode(db, user.id, hashToken(normaliseRecoveryCode(code)));
  if (isUsed) await appendAccountEvent(db, { organizationId: user.organizationId, userId: user.id, actorUserId: user.id, kind: 'recovery_code_used', ip: client.ip });
  return isUsed;
}

async function startSession(found: UserWithOrg, client: ClientInfo): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await insertSession(db, {
    userId: found.user.id,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + env.SESSION_MAX_DAYS * 24 * HOUR),
    previousLoginAt: found.user.lastLoginAt,
    ip: client.ip,
    userAgent: client.userAgent?.slice(0, 300) ?? null,
  });
  return token;
}

export type SignInOutcome = { result: LoginResult; token: string | null };

export async function signIn(input: LoginRequest, client: ClientInfo, presentedToken: string | null): Promise<SignInOutcome> {
  requireAccounts();
  await reserve(input.email, client.ip);
  const found = await findUserByEmail(db, input.email);
  let isPasswordRight = await verifyPassword(found?.user.passwordHash ?? null, input.password);
  if (isPasswordRight && found?.user.mustChangePassword && found.user.tempPasswordExpiresAt && found.user.tempPasswordExpiresAt.getTime() < Date.now()) {
    isPasswordRight = false;
  }
  if (!found || !isPasswordRight) {
    await appendAccountEvent(db, { organizationId: found?.user.organizationId ?? null, userId: found?.user.id ?? null, actorUserId: null, kind: 'login_failed', ip: client.ip, details: { reason: 'password' } });
    throw new AppError('INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng.');
  }
  const { user, organization } = found;
  if (user.isDisabled || organization?.status === 'suspended') {
    await giveBack(input.email, client.ip);
    await appendAccountEvent(db, { organizationId: user.organizationId, userId: user.id, actorUserId: null, kind: 'login_blocked', ip: client.ip, details: { reason: user.isDisabled ? 'account_disabled' : 'organization_suspended' } });
    throw new AppError('ACCOUNT_DISABLED', user.isDisabled ? 'Tài khoản này đã bị khoá. Bạn nhờ chủ tổ chức mở lại.' : 'Tổ chức của bạn đang tạm khoá. Bạn liên hệ DIGINOVATE.');
  }
  if (user.totpSecretEnc) {
    if (!input.code) {
      // The password was right; the second factor still counts against the limit when it is wrong.
      await giveBack(input.email, client.ip);
      return { result: { status: 'code_required' }, token: null };
    }
    if (!(await checkSecondFactor(found, input.code, client))) {
      await appendAccountEvent(db, { organizationId: user.organizationId, userId: user.id, actorUserId: null, kind: 'login_failed', ip: client.ip, details: { reason: 'code' } });
      throw new AppError('INVALID_CODE', 'Mã không đúng hoặc đã dùng. Bạn nhập mã mới trong ứng dụng xác thực.');
    }
  }
  await clearAttempts(db, `email:${input.email}`);
  if (client.ip) await returnAttempt(db, `ip:${client.ip}`);
  // Never keep a session id the browser came with: a new one is made at every sign-in.
  if (presentedToken) {
    const old = await findActiveSession(db, hashToken(presentedToken), new Date(0), new Date());
    if (old) await revokeSession(db, old.session.id, user.id);
  }
  const token = await startSession(found, client);
  const now = new Date();
  await updateUser(db, user.id, { lastLoginAt: now }, user.id);
  await appendAccountEvent(db, { organizationId: user.organizationId, userId: user.id, actorUserId: user.id, kind: 'login_ok', ip: client.ip });
  return { result: { status: 'signed_in', account: await toAccount(found) }, token };
}

/** The signed-in session for a cookie token, or null. Moves the idle clock at most once a minute. */
export async function resolveSession(token: string): Promise<ActiveSession | null> {
  const now = new Date();
  const found = await findActiveSession(db, hashToken(token), new Date(now.getTime() - env.SESSION_IDLE_HOURS * HOUR), now);
  if (!found) return null;
  if (found.user.isDisabled || found.organization?.status === 'suspended') return null;
  if (now.getTime() - found.session.lastSeenAt.getTime() > 60_000) await touchSession(db, found.session.id, now);
  return found;
}

export async function signOut(session: ActiveSession, client: ClientInfo): Promise<void> {
  await revokeSession(db, session.session.id, session.user.id);
  await appendAccountEvent(db, { organizationId: session.user.organizationId, userId: session.user.id, actorUserId: session.user.id, kind: 'logout', ip: client.ip });
}

const NOTICE_KINDS = ['password_reset', 'password_reset_by_email', 'totp_reset', 'recovery_code_used', 'login_failed'] as const;

export async function sessionInfo(found: UserWithOrg, since: Date | null): Promise<SessionInfo> {
  const events = await accountEventsSince(db, found.user.id, NOTICE_KINDS, since);
  const notices: AccountNotice[] = [];
  for (const e of events) {
    const at = e.createdAt.toISOString();
    if (e.kind === 'password_reset') notices.push({ kind: 'password_reset', at, text: 'Mật khẩu của bạn đã được đặt lại bởi người quản lý.' });
    if (e.kind === 'password_reset_by_email') notices.push({ kind: 'password_reset_by_email', at, text: 'Mật khẩu của bạn đã được đặt lại bằng đường dẫn gửi qua email.' });
    if (e.kind === 'totp_reset') notices.push({ kind: 'totp_reset', at, text: 'Xác thực 2 bước của bạn đã được gỡ bởi người quản lý.' });
    if (e.kind === 'recovery_code_used') notices.push({ kind: 'recovery_code_used', at, text: 'Một mã dự phòng đã được dùng để đăng nhập.' });
  }
  const failed = events.filter((e) => e.kind === 'login_failed');
  const lastFailed = failed[0];
  if (lastFailed) notices.push({ kind: 'failed_sign_ins', at: lastFailed.createdAt.toISOString(), text: `Có ${failed.length} lần đăng nhập sai vào tài khoản này từ lần bạn đăng nhập trước.` });
  return { mode: env.AUTH_MODE, account: await toAccount(found), notices, canResetByEmail: canResetByEmail() };
}

export type Rotated = { account: Account; token: string };

/** Ends every other session and replaces this one, after a change of password or of sign-in rights. */
async function rotate(found: UserWithOrg, client: ClientInfo): Promise<string> {
  await revokeUserSessions(db, found.user.id, found.user.id);
  return startSession(found, client);
}

export async function changePassword(session: ActiveSession, input: ChangePasswordRequest, client: ClientInfo): Promise<Rotated> {
  requireAccounts();
  const { user } = session;
  const email = user.email ?? user.id;
  await reserve(email, client.ip);
  if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
    await appendAccountEvent(db, { organizationId: user.organizationId, userId: user.id, actorUserId: user.id, kind: 'password_change_failed', ip: client.ip });
    throw new AppError('INVALID_CREDENTIALS', 'Mật khẩu hiện tại không đúng.');
  }
  await giveBack(email, client.ip);
  if (input.newPassword === input.currentPassword) throw new AppError('VALIDATION_FAILED', 'Mật khẩu mới phải khác mật khẩu hiện tại.');
  if (user.email && input.newPassword.toLowerCase().includes(user.email.split('@')[0] ?? user.email)) {
    throw new AppError('VALIDATION_FAILED', 'Mật khẩu không nên chứa tên email của bạn.');
  }
  const now = new Date();
  await updateUser(db, user.id, { passwordHash: await hashPassword(input.newPassword), passwordChangedAt: now, mustChangePassword: false, tempPasswordExpiresAt: null }, user.id);
  await appendAccountEvent(db, { organizationId: user.organizationId, userId: user.id, actorUserId: user.id, kind: 'password_changed', ip: client.ip });
  const updated: UserWithOrg = { user: { ...user, mustChangePassword: false }, organization: session.organization };
  const token = await rotate(updated, client);
  return { account: await toAccount(updated), token };
}

export async function startTotpSetup(session: ActiveSession): Promise<TotpSetup> {
  requireAccounts();
  const { user } = session;
  if (user.totpSecretEnc) throw new AppError('CONFLICT', 'Xác thực 2 bước đã bật.');
  const secret = newTotpSecret();
  await updateUser(db, user.id, { totpPendingEnc: sealSecret(secret, totpKey()) }, user.id);
  const uri = otpauthUri(secret, user.email ?? user.name, ISSUER);
  return { secret: base32Encode(secret), uri, qrSvg: qrSvg(uri) };
}

async function newRecoveryCodes(userId: string): Promise<string[]> {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, newRecoveryCode);
  await replaceRecoveryCodes(db, userId, codes.map((c) => hashToken(normaliseRecoveryCode(c))), userId);
  return codes;
}

export async function enableTotp(session: ActiveSession, code: string, client: ClientInfo): Promise<TotpEnableResult & { token: string }> {
  requireAccounts();
  const { user } = session;
  if (user.totpSecretEnc) throw new AppError('CONFLICT', 'Xác thực 2 bước đã bật.');
  if (!user.totpPendingEnc) throw new AppError('CONFLICT', 'Bạn bắt đầu lại bước quét mã QR.');
  const step = matchTotp(openSecret(user.totpPendingEnc, totpKey()), code, Date.now(), null);
  if (step === null) throw new AppError('INVALID_CODE', 'Mã chưa đúng. Bạn kiểm tra giờ trên điện thoại rồi nhập mã mới.');
  const now = new Date();
  await updateUser(db, user.id, { totpSecretEnc: user.totpPendingEnc, totpPendingEnc: null, totpEnabledAt: now, totpLastStep: step }, user.id);
  const recoveryCodes = await newRecoveryCodes(user.id);
  await appendAccountEvent(db, { organizationId: user.organizationId, userId: user.id, actorUserId: user.id, kind: 'totp_enabled', ip: client.ip });
  const updated: UserWithOrg = { user: { ...user, totpSecretEnc: user.totpPendingEnc, totpPendingEnc: null, totpEnabledAt: now, totpLastStep: step }, organization: session.organization };
  const token = await rotate(updated, client);
  return { recoveryCodes, account: await toAccount(updated), token };
}

/** Only members may turn it off; owners and platform admins must keep it. */
export async function disableTotp(session: ActiveSession, password: string, code: string, client: ClientInfo): Promise<Account> {
  requireAccounts();
  const { user } = session;
  if (roleNeedsTotp(user.role)) throw new AppError('FORBIDDEN', 'Vai trò của bạn bắt buộc dùng xác thực 2 bước.');
  if (!user.totpSecretEnc) throw new AppError('CONFLICT', 'Xác thực 2 bước chưa bật.');
  const email = user.email ?? user.id;
  await reserve(email, client.ip);
  if (!(await verifyPassword(user.passwordHash, password))) throw new AppError('INVALID_CREDENTIALS', 'Mật khẩu không đúng.');
  if (!(await checkSecondFactor(session, code, client))) throw new AppError('INVALID_CODE', 'Mã không đúng hoặc đã dùng.');
  await giveBack(email, client.ip);
  await updateUser(db, user.id, { totpSecretEnc: null, totpPendingEnc: null, totpEnabledAt: null, totpLastStep: null }, user.id);
  await replaceRecoveryCodes(db, user.id, [], user.id);
  await appendAccountEvent(db, { organizationId: user.organizationId, userId: user.id, actorUserId: user.id, kind: 'totp_disabled', ip: client.ip });
  return toAccount({ user: { ...user, totpSecretEnc: null }, organization: session.organization });
}

/** A new set of recovery codes; the old ones stop working. Needs a current code from the app. */
export async function renewRecoveryCodes(session: ActiveSession, code: string, client: ClientInfo): Promise<string[]> {
  requireAccounts();
  const { user } = session;
  if (!user.totpSecretEnc) throw new AppError('CONFLICT', 'Xác thực 2 bước chưa bật.');
  const email = user.email ?? user.id;
  await reserve(email, client.ip);
  const step = matchTotp(openSecret(user.totpSecretEnc, totpKey()), code, Date.now(), user.totpLastStep);
  if (step === null || !(await claimTotpStep(db, user.id, step))) throw new AppError('INVALID_CODE', 'Mã không đúng hoặc đã dùng.');
  await giveBack(email, client.ip);
  const codes = await newRecoveryCodes(user.id);
  await appendAccountEvent(db, { organizationId: user.organizationId, userId: user.id, actorUserId: user.id, kind: 'recovery_codes_renewed', ip: client.ip });
  return codes;
}

export type NewAccount = { name: string; email: string; role: AccountRole; organizationId: string | null };

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .map((p) => p[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

/**
 * Makes an account with a 16-character temporary password, shown once to the person who
 * made it. The new person must pick their own password at the first sign-in.
 */
export async function createAccount(input: NewAccount, actorUserId: string | null, client: ClientInfo): Promise<{ account: Account; temporaryPassword: string }> {
  if ((input.role === 'platform_admin') !== (input.organizationId === null)) throw new AppError('VALIDATION_FAILED', 'Only a platform admin has no organisation');
  if (await findUserByEmail(db, input.email)) throw new AppError('CONFLICT', 'Email này đã có tài khoản.');
  const password = temporaryPassword();
  const id = uuidv7();
  await insertUser(db, {
    id,
    name: input.name,
    initials: initialsOf(input.name),
    email: input.email,
    role: input.role,
    organizationId: input.organizationId,
    passwordHash: await hashPassword(password),
    mustChangePassword: true,
    tempPasswordExpiresAt: new Date(Date.now() + TEMP_PASSWORD_TTL_MS),
    updatedBy: actorUserId ?? 'system',
  });
  await appendAccountEvent(db, { organizationId: input.organizationId, userId: id, actorUserId, kind: 'account_created', ip: client.ip, details: { role: input.role } });
  const found = await findUserById(db, id);
  if (!found) throw new AppError('INTERNAL', 'The new account could not be read back');
  return { account: await toAccount(found), temporaryPassword: password };
}

/**
 * A new temporary password for someone else (an owner for a member, a platform admin for an
 * owner, or the setup script). Every session of the account ends, and the person is told at
 * the next sign-in. With `resetTotp`, two-step sign-in is removed too (a lost phone).
 */
export async function issueTemporaryPassword(userId: string, actorUserId: string | null, options: { email?: string; resetTotp?: boolean }, client: ClientInfo): Promise<string> {
  const found = await findUserById(db, userId);
  if (!found) throw new AppError('NOT_FOUND', 'Account not found');
  if (options.email && options.email !== found.user.email) {
    const taken = await findUserByEmail(db, options.email);
    if (taken) throw new AppError('CONFLICT', 'Email này đã có tài khoản.');
  }
  const password = temporaryPassword();
  const by = actorUserId ?? 'system';
  await updateUser(
    db,
    userId,
    {
      ...(options.email ? { email: options.email } : {}),
      passwordHash: await hashPassword(password),
      mustChangePassword: true,
      tempPasswordExpiresAt: new Date(Date.now() + TEMP_PASSWORD_TTL_MS),
      ...(options.resetTotp ? { totpSecretEnc: null, totpPendingEnc: null, totpEnabledAt: null, totpLastStep: null } : {}),
    },
    by,
  );
  await revokeUserSessions(db, userId, by);
  if (options.resetTotp) {
    await replaceRecoveryCodes(db, userId, [], by);
    await appendAccountEvent(db, { organizationId: found.user.organizationId, userId, actorUserId, kind: 'totp_reset', ip: client.ip });
  }
  await appendAccountEvent(db, { organizationId: found.user.organizationId, userId, actorUserId, kind: 'password_reset', ip: client.ip });
  return password;
}

/** A reset link works for 30 minutes. */
const RESET_TTL_MS = 30 * 60 * 1000;
/** Three reset emails an hour for one address, then a wait; more for one network address. */
const RESET_EMAIL_LIMIT: AttemptLimit = { threshold: 3, baseLockMs: 15 * 60_000, maxLockMs: 24 * HOUR, windowMs: HOUR };
const RESET_IP_LIMIT: AttemptLimit = { threshold: 10, baseLockMs: 15 * 60_000, maxLockMs: 24 * HOUR, windowMs: HOUR };

/** The server can send mail: the sign-in page then offers "Forgot password?". */
export function canResetByEmail(): boolean {
  return env.AUTH_MODE === 'accounts' && Boolean(env.SMTP_URL && env.MAIL_FROM && env.APP_URL);
}

function resetEmailText(name: string, link: string): string {
  return [
    `Chào ${name},`,
    '',
    'Có yêu cầu đặt lại mật khẩu ThumbDesk cho email này. Bạn mở đường dẫn dưới đây trong 30 phút để đặt mật khẩu mới:',
    '',
    link,
    '',
    'Đường dẫn chỉ dùng được một lần. Nếu bạn không yêu cầu, bạn bỏ qua thư này: mật khẩu cũ vẫn dùng được.',
    '',
    'ThumbDesk',
  ].join('\n');
}

/**
 * "Forgot password?" (docs/09 section 3). Answers the same way whether the email has an account
 * or not, and sends nothing past the limits, so it cannot be used to find accounts. The link
 * carries the token after "#": browsers do not send that part to servers or write it in logs.
 */
export async function requestPasswordReset(email: string, client: ClientInfo): Promise<void> {
  requireAccounts();
  if (!canResetByEmail() || !env.SMTP_URL || !env.MAIL_FROM || !env.APP_URL) {
    throw new AppError('FORBIDDEN', 'Máy chủ chưa gửi được email. Bạn nhờ chủ tổ chức đặt lại mật khẩu.');
  }
  const now = new Date();
  if (!(await reserveAttempt(db, `reset-email:${email}`, RESET_EMAIL_LIMIT, now))) return;
  if (client.ip && !(await reserveAttempt(db, `reset-ip:${client.ip}`, RESET_IP_LIMIT, now))) return;
  const found = await findUserByEmail(db, email);
  if (!found || found.user.isDisabled || !found.user.passwordHash || !found.user.email) return;
  if (found.organization && found.organization.status !== 'active') return;
  const token = randomBytes(32).toString('base64url');
  await insertResetToken(db, { userId: found.user.id, tokenHash: hashToken(token), expiresAt: new Date(now.getTime() + RESET_TTL_MS), ip: client.ip }, now);
  await appendAccountEvent(db, { organizationId: found.user.organizationId, userId: found.user.id, actorUserId: null, kind: 'password_reset_requested', ip: client.ip });
  const link = `${env.APP_URL.replace(/\/+$/, '')}/reset-password#token=${token}`;
  const settings = parseSmtpUrl(env.SMTP_URL);
  // Not awaited: a slow mail server must not make known emails answer slower than unknown ones.
  void sendMail(settings, { from: env.MAIL_FROM, to: found.user.email, subject: 'Đặt lại mật khẩu ThumbDesk', text: resetEmailText(found.user.name, link) }).catch((error: unknown) =>
    console.error('password reset email failed', error instanceof Error ? error.message : error),
  );
}

/**
 * Sets a new password from a reset link. The link works once; every session of the account
 * ends; two-step sign-in stays on, so the person still needs their code to sign in.
 */
export async function confirmPasswordReset(token: string, newPassword: string, client: ClientInfo): Promise<void> {
  requireAccounts();
  const now = new Date();
  if (client.ip && !(await reserveAttempt(db, `reset-ip:${client.ip}`, RESET_IP_LIMIT, now))) throw await tooMany(`reset-ip:${client.ip}`);
  const tokenHash = hashToken(token);
  const passwordHash = await hashPassword(newPassword);
  const userId = await db.transaction(async (tx) => {
    const claimed = await claimResetToken(tx, tokenHash, now);
    if (!claimed) return null;
    const found = await findUserById(tx, claimed);
    if (!found || found.user.isDisabled) return null;
    if (found.user.email && newPassword.toLowerCase().includes(found.user.email.split('@')[0] ?? found.user.email)) {
      throw new AppError('VALIDATION_FAILED', 'Mật khẩu không nên chứa tên email của bạn.');
    }
    await updateUser(tx, found.user.id, { passwordHash, passwordChangedAt: now, mustChangePassword: false, tempPasswordExpiresAt: null }, found.user.id);
    await revokeUserSessions(tx, found.user.id, found.user.id);
    await appendAccountEvent(tx, { organizationId: found.user.organizationId, userId: found.user.id, actorUserId: found.user.id, kind: 'password_reset_by_email', ip: client.ip });
    if (found.user.email) await clearAttempts(tx, `email:${found.user.email}`);
    return found.user.id;
  });
  if (!userId) throw new AppError('VALIDATION_FAILED', 'Đường dẫn đặt lại mật khẩu đã hết hạn hoặc đã dùng. Bạn yêu cầu đường dẫn mới.');
  if (client.ip) await returnAttempt(db, `reset-ip:${client.ip}`);
}
