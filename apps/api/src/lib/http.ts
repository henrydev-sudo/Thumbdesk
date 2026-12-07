import type { z } from 'zod';
import { AppError } from './app-error.js';

/** Validates any request input at the route boundary. */
export function parse<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const message = result.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
    throw new AppError('VALIDATION_FAILED', message, result.error.issues);
  }
  return result.data;
}

export function ok<T>(data: T): { data: T } {
  return { data };
}

/** Where a request came from, for the account log. */
export function clientInfo(request: { ip: string; headers: Record<string, string | string[] | undefined> }): { ip: string | null; userAgent: string | null } {
  const agent = request.headers['user-agent'];
  return { ip: request.ip || null, userAgent: typeof agent === 'string' ? agent : null };
}
