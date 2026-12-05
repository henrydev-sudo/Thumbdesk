import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { uuidv7 } from '@thumbdesk/shared';
import { db } from '../db/client.js';
import { users } from '../db/schema.js';
import { env } from '../env.js';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
  }
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((p) => p[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

/**
 * Temporary single-account sign-in (open decision #4 in docs/06-build-plan.md): every
 * request acts as DEV_USER_NAME. Replace with the internal SSO from the security skill.
 */
export async function registerCurrentUser(app: FastifyInstance): Promise<void> {
  let [user] = await db.select().from(users).where(eq(users.name, env.DEV_USER_NAME));
  if (!user) {
    [user] = await db
      .insert(users)
      .values({ id: uuidv7(), name: env.DEV_USER_NAME, initials: initials(env.DEV_USER_NAME), updatedBy: 'system' })
      .returning();
  }
  const userId = user?.id;
  if (!userId) throw new Error('Could not load the development user');
  app.decorateRequest('userId', '');
  app.addHook('onRequest', async (request) => {
    request.userId = userId;
  });
}
