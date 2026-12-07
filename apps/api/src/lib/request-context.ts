import { AsyncLocalStorage } from 'node:async_hooks';
import type { AccountRole } from '@thumbdesk/shared';
import { AppError } from './app-error.js';

/**
 * Who a piece of work is done for. Set once per request by the current-user plugin and
 * carried through every await, including agent runs started by the request. Work that
 * starts outside a request (restart recovery, timers) sets it with runAs.
 */
export type RequestContext = { userId: string; organizationId: string | null; role: AccountRole };

const storage = new AsyncLocalStorage<RequestContext>();

export function runAs<T>(context: RequestContext, work: () => T): T {
  return storage.run(context, work);
}

export function currentContext(): RequestContext | null {
  return storage.getStore() ?? null;
}

/**
 * The organisation whose data this work may touch. Fails closed: with no context it throws
 * instead of reading everything, and a platform admin (no organisation) is refused.
 */
export function currentOrganizationId(): string {
  const context = storage.getStore();
  if (!context) throw new Error('No request context: organisation data was read outside a request or runAs');
  if (!context.organizationId) throw new AppError('FORBIDDEN', 'Tài khoản quản trị nền tảng không mở dữ liệu của tổ chức.');
  return context.organizationId;
}

/** Refuses the work unless the person asking has one of these roles. Checked in the API, not only in the UI. */
export function requireRole(...roles: AccountRole[]): RequestContext {
  const context = storage.getStore();
  if (!context || !roles.includes(context.role)) throw new AppError('FORBIDDEN', 'Tài khoản của bạn không có quyền làm việc này.');
  return context;
}
