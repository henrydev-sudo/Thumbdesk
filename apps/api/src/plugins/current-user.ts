import type { FastifyInstance, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import { roleNeedsTotp, uuidv7, type AccountRole } from '@thumbdesk/shared';
import { db } from '../db/client.js';
import { organizations, users } from '../db/schema.js';
import { env } from '../env.js';
import { AppError } from '../lib/app-error.js';
import { readCookie } from '../lib/cookies.js';
import { runAs, type RequestContext } from '../lib/request-context.js';
import type { ActiveSession } from '../modules/auth/auth.queries.js';
import { resolveSession, SESSION_COOKIE } from '../modules/auth/auth.service.js';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
    /** The signed-in session in accounts mode; null in single-user mode or when signed out. */
    session: ActiveSession | null;
  }
}

/** The organisation migration 0018 made for everything that existed before accounts. */
export const DIGINOVATE_ORG_ID = '01930000-0000-7000-8000-000000000001';

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((p) => p[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

/** Routes anyone may call: the health check, signing in, and the AI gateway (it checks its own token). */
function isPublic(url: string): boolean {
  return url === '/api/health' || url === '/api/auth/session' || url === '/api/auth/login' || url === '/api/auth/logout' || url === '/api/auth/password-reset/request' || url === '/api/auth/password-reset/confirm' || url.startsWith('/api/ai-gateway') || url.startsWith('/api/model-bridge') || url.startsWith('/mcp');
  // The gateway routes check their own token and accept only this machine.
}

/**
 * Which roles may call a part of the API. /admin is the platform admin's alone, /team the
 * owner's. The platform admin reaches nothing else: no design content of any organisation.
 */
export function roleMayUse(role: AccountRole, url: string): boolean {
  if (url.startsWith('/api/admin')) return role === 'platform_admin';
  if (url.startsWith('/api/team')) return role === 'org_owner';
  if (role === 'platform_admin') return url.startsWith('/api/auth/') || isPublic(url);
  return true;
}

/** Routes a signed-in person may use before changing a temporary password or setting up two-step sign-in. */
function isSetupRoute(url: string): boolean {
  return url.startsWith('/api/auth/');
}

async function singleUser(): Promise<RequestContext> {
  await db.insert(organizations).values({ id: DIGINOVATE_ORG_ID, name: 'DIGINOVATE', updatedBy: 'system' }).onConflictDoNothing();
  let [user] = await db.select().from(users).where(eq(users.name, env.DEV_USER_NAME));
  if (!user) {
    [user] = await db
      .insert(users)
      .values({ id: uuidv7(), name: env.DEV_USER_NAME, initials: initials(env.DEV_USER_NAME), organizationId: DIGINOVATE_ORG_ID, role: 'org_owner', updatedBy: 'system' })
      .returning();
  }
  if (!user) throw new Error('Could not load the development user');
  return { userId: user.id, organizationId: user.organizationId, role: user.role };
}

function contextOf(found: ActiveSession): RequestContext {
  return { userId: found.user.id, organizationId: found.user.organizationId, role: found.user.role };
}

async function accountsContext(request: FastifyRequest): Promise<RequestContext | null> {
  const token = readCookie(request.headers.cookie, SESSION_COOKIE);
  const found = token ? await resolveSession(token) : null;
  request.session = found;
  const url = request.routeOptions.url ?? request.url;
  if (!found) {
    if (isPublic(url)) return null;
    throw new AppError('UNAUTHENTICATED', 'Bạn cần đăng nhập.');
  }
  const pendingSetup = found.user.mustChangePassword || (roleNeedsTotp(found.user.role) && !found.user.totpSecretEnc);
  if (pendingSetup && !isSetupRoute(url) && !isPublic(url)) {
    throw new AppError('ACCOUNT_SETUP_REQUIRED', found.user.mustChangePassword ? 'Bạn đổi mật khẩu tạm trước khi làm tiếp.' : 'Bạn bật xác thực 2 bước trước khi làm tiếp.');
  }
  if (!roleMayUse(found.user.role, url)) throw new AppError('FORBIDDEN', 'Tài khoản của bạn không có quyền mở trang này.');
  return contextOf(found);
}

/**
 * Who is asking. single-user: every request acts as DEV_USER_NAME (the Mac app). accounts:
 * the session cookie decides, and a request without one only reaches the public routes.
 * The rest of the request runs inside the request context (lib/request-context.ts).
 */
export async function registerCurrentUser(app: FastifyInstance): Promise<void> {
  const fixed = env.AUTH_MODE === 'single-user' ? await singleUser() : null;
  app.decorateRequest('userId', '');
  app.decorateRequest('session', null);
  app.addHook('onRequest', (request, _reply, done) => {
    const resolve = fixed
      ? roleMayUse(fixed.role, request.routeOptions.url ?? request.url)
        ? Promise.resolve(fixed)
        : Promise.reject(new AppError('FORBIDDEN', 'Tài khoản của bạn không có quyền mở trang này.'))
      : accountsContext(request);
    resolve.then(
      (context) => {
        if (!context) return done();
        request.userId = context.userId;
        runAs(context, () => done());
      },
      (error: unknown) => done(error instanceof Error ? error : new Error(String(error))),
    );
  });
}
