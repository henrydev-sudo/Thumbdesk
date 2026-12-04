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
