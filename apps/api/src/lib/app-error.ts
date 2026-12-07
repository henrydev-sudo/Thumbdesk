import type { ErrorCode } from '@thumbdesk/shared';

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  CONFLICT: 409,
  ALREADY_SCORED: 409,
  MUST_HAVE_MISSING: 422,
  DOCUMENT_VERSION_CONFLICT: 409,
  SCORE_BELOW_THRESHOLD: 422,
  SCORE_SIMULATED: 422,
  SCORE_DRAFT: 422,
  EVALUATION_MISSING: 422,
  PROJECT_NOT_APPROVED: 422,
  AGENT_BUSY: 409,
  AGENT_FAILED: 500,
  NOTHING_TO_UNDO: 409,
  NOTHING_TO_REDO: 409,
  UNSUPPORTED_FILE: 415,
  FILE_TOO_LARGE: 413,
  ZONE_FULL: 409,
  PROPOSAL_ALREADY_DECIDED: 409,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  INVALID_CODE: 401,
  TOO_MANY_ATTEMPTS: 429,
  ACCOUNT_DISABLED: 403,
  ACCOUNT_SETUP_REQUIRED: 403,
  CREDITS_EXHAUSTED: 402,
  INTERNAL: 500,
};

export class AppError extends Error {
  override name = 'AppError';
  readonly statusCode: number;

  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.statusCode = STATUS[code];
  }
}

export function notFound(what: string): AppError {
  return new AppError('NOT_FOUND', `${what} not found`);
}
