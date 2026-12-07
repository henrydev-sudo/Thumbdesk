import { changePasswordRequestSchema, loginRequestSchema, passwordResetConfirmSchema, passwordResetRequestSchema, totpDisableRequestSchema, totpEnableRequestSchema, type Account, type LoginResult, type SessionInfo, type TotpEnableResult, type TotpSetup } from '@thumbdesk/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { db } from '../../db/client.js';
import { cookiesAreSecure, env } from '../../env.js';
import { AppError } from '../../lib/app-error.js';
import { readCookie, serializeCookie } from '../../lib/cookies.js';
import { parse } from '../../lib/http.js';
import { findUserById } from './auth.queries.js';
import { canResetByEmail, changePassword, confirmPasswordReset, disableTotp, requestPasswordReset, enableTotp, renewRecoveryCodes, SESSION_COOKIE, sessionInfo, signIn, signOut, startTotpSetup, toAccount, type ClientInfo } from './auth.service.js';

function client(request: FastifyRequest): ClientInfo {
  const agent = request.headers['user-agent'];
  return { ip: request.ip || null, userAgent: typeof agent === 'string' ? agent : null };
}

function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.header('set-cookie', serializeCookie(SESSION_COOKIE, token, { maxAgeSeconds: env.SESSION_MAX_DAYS * 24 * 3600, isSecure: cookiesAreSecure() }));
}

function clearSessionCookie(reply: FastifyReply): void {
  reply.header('set-cookie', serializeCookie(SESSION_COOKIE, '', { maxAgeSeconds: 0, isSecure: cookiesAreSecure() }));
}

function signedIn(request: FastifyRequest) {
  if (!request.session) throw new AppError('UNAUTHENTICATED', 'Bạn cần đăng nhập.');
  return request.session;
}

/** Sign-in, sign-out, password and two-step sign-in (docs/09 section 3). */
export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get('/auth/session', async (request) => {
    if (env.AUTH_MODE === 'single-user') {
      const found = await findUserById(db, request.userId);
      if (!found) throw new AppError('INTERNAL', 'The single-user account is missing');
      const data: SessionInfo = { mode: 'single-user', account: await toAccount(found), notices: [], canResetByEmail: false };
      return { data };
    }
    if (!request.session) {
      const data: SessionInfo = { mode: 'accounts', account: null, notices: [], canResetByEmail: canResetByEmail() };
      return { data };
    }
    return { data: await sessionInfo(request.session, request.session.session.previousLoginAt) };
  });

  app.post('/auth/login', async (request, reply) => {
    const input = parse(loginRequestSchema, request.body);
    const outcome = await signIn(input, client(request), readCookie(request.headers.cookie, SESSION_COOKIE));
    if (outcome.token) setSessionCookie(reply, outcome.token);
    const data: LoginResult = outcome.result;
    return { data };
  });

  // "Forgot password?": always 202, whether the email has an account or not.
  app.post('/auth/password-reset/request', async (request, reply) => {
    const { email } = parse(passwordResetRequestSchema, request.body);
    await requestPasswordReset(email, client(request));
    return reply.status(202).send({ data: { isSent: true } });
  });

  app.post('/auth/password-reset/confirm', async (request, reply) => {
    const { token, newPassword } = parse(passwordResetConfirmSchema, request.body);
    await confirmPasswordReset(token, newPassword, client(request));
    return reply.status(204).send();
  });

  app.post('/auth/logout', async (request, reply) => {
    if (request.session) await signOut(request.session, client(request));
    clearSessionCookie(reply);
    return reply.status(204).send();
  });

  app.post('/auth/password', async (request, reply) => {
    const input = parse(changePasswordRequestSchema, request.body);
    const { account, token } = await changePassword(signedIn(request), input, client(request));
    setSessionCookie(reply, token);
    const data: Account = account;
    return { data };
  });

  app.post('/auth/totp/setup', async (request) => {
    const data: TotpSetup = await startTotpSetup(signedIn(request));
    return { data };
  });

  app.post('/auth/totp/enable', async (request, reply) => {
    const { code } = parse(totpEnableRequestSchema, request.body);
    const { token, ...result } = await enableTotp(signedIn(request), code, client(request));
    setSessionCookie(reply, token);
    const data: TotpEnableResult = result;
    return { data };
  });

  app.post('/auth/totp/disable', async (request) => {
    const { password, code } = parse(totpDisableRequestSchema, request.body);
    const data: Account = await disableTotp(signedIn(request), password, code, client(request));
    return { data };
  });

  app.post('/auth/totp/recovery-codes', async (request) => {
    const { code } = parse(totpEnableRequestSchema, request.body);
    const recoveryCodes = await renewRecoveryCodes(signedIn(request), code, client(request));
    return { data: { recoveryCodes } };
  });
}
