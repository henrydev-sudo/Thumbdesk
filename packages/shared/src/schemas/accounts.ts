import { z } from 'zod';

/**
 * Accounts of the commercial edition (docs/09-commercial-edition.md). A platform admin runs
 * ThumbDesk and belongs to no organisation; an owner and members belong to exactly one.
 */
export const ACCOUNT_ROLES = ['platform_admin', 'org_owner', 'member'] as const;
export const accountRoleSchema = z.enum(ACCOUNT_ROLES);
export type AccountRole = z.infer<typeof accountRoleSchema>;

export const ROLE_LABELS: Record<AccountRole, string> = { platform_admin: 'Platform admin', org_owner: 'Owner', member: 'Member' };

/** single-user: today's one-person app with no sign-in. accounts: sign-in with email and password. */
export const AUTH_MODES = ['single-user', 'accounts'] as const;
export type AuthMode = (typeof AUTH_MODES)[number];

/** Two-step sign-in is required for the roles that manage people or money (docs/09 section 3). */
export function roleNeedsTotp(role: AccountRole): boolean {
  return role === 'platform_admin' || role === 'org_owner';
}

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .email('Email chưa đúng dạng, ví dụ ten@congty.vn.');

export const newPasswordSchema = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Mật khẩu cần ít nhất ${MIN_PASSWORD_LENGTH} ký tự.`)
  .max(MAX_PASSWORD_LENGTH, `Mật khẩu dài tối đa ${MAX_PASSWORD_LENGTH} ký tự.`)
  .refine((v) => new Set(v).size >= 4, 'Mật khẩu cần ít nhất 4 ký tự khác nhau.');

/** A 6-digit code from the authenticator app, or a recovery code like ABCDE-FGHJK. */
export const signInCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .transform((v) => v.replace(/\s+/g, ''))
  .refine((v) => /^\d{6}$/.test(v) || /^[A-Z2-9]{5}-?[A-Z2-9]{5}$/.test(v), 'Mã gồm 6 số, hoặc mã dự phòng dạng ABCDE-FGHJK.');

export const loginRequestSchema = z.object({
  email: emailSchema,
  // Not the new-password rules: an old password that breaks them must still sign in.
  password: z.string().min(1, 'Bạn nhập mật khẩu.').max(MAX_PASSWORD_LENGTH),
  code: signInCodeSchema.optional(),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const accountSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  initials: z.string(),
  email: z.string().nullable(),
  role: accountRoleSchema,
  organization: z.object({ id: z.string().uuid(), name: z.string() }).nullable(),
  hasTotp: z.boolean(),
  /** Signed in with a temporary password: only changing it is allowed until then. */
  mustChangePassword: z.boolean(),
  /** The role needs two-step sign-in and it is not set up yet: only setting it up is allowed. */
  needsTotpSetup: z.boolean(),
  recoveryCodesLeft: z.number().int(),
  lastLoginAt: z.string().nullable(),
});
export type Account = z.infer<typeof accountSchema>;

/** Things that happened to the account since the last sign-in, told once on the next one. */
export const accountNoticeSchema = z.object({
  kind: z.enum(['password_reset', 'password_reset_by_email', 'totp_reset', 'recovery_code_used', 'failed_sign_ins']),
  at: z.string(),
  text: z.string(),
});
export type AccountNotice = z.infer<typeof accountNoticeSchema>;

export const sessionInfoSchema = z.object({
  mode: z.enum(AUTH_MODES),
  /** Null when nobody is signed in (accounts mode only). */
  account: accountSchema.nullable(),
  notices: z.array(accountNoticeSchema),
  /** The server can send email: the sign-in page offers "Forgot password?". */
  canResetByEmail: z.boolean(),
});
export type SessionInfo = z.infer<typeof sessionInfoSchema>;

export const loginResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('signed_in'), account: accountSchema }),
  /** The password was right and the account has two-step sign-in: send it again with a code. */
  z.object({ status: z.literal('code_required') }),
]);
export type LoginResult = z.infer<typeof loginResultSchema>;

export const changePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1, 'Bạn nhập mật khẩu hiện tại.').max(MAX_PASSWORD_LENGTH),
  newPassword: newPasswordSchema,
});
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;

export const totpSetupSchema = z.object({
  /** Base32, for typing into the app when the QR code cannot be scanned. */
  secret: z.string(),
  uri: z.string(),
  qrSvg: z.string(),
});
export type TotpSetup = z.infer<typeof totpSetupSchema>;

export const totpEnableRequestSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Mã gồm 6 số trong ứng dụng xác thực.') });
export const totpEnableResultSchema = z.object({ recoveryCodes: z.array(z.string()), account: accountSchema });
export type TotpEnableResult = z.infer<typeof totpEnableResultSchema>;

export const totpDisableRequestSchema = z.object({
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  code: signInCodeSchema,
});

/** One person of the organisation, as the owner sees them on the Team page. */
export const teamMemberSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  initials: z.string(),
  email: z.string().nullable(),
  role: accountRoleSchema,
  isDisabled: z.boolean(),
  /** Has not signed in with the temporary password and picked a real one yet. */
  mustChangePassword: z.boolean(),
  hasTotp: z.boolean(),
  lastLoginAt: z.string().nullable(),
  createdAt: z.string(),
  isYou: z.boolean(),
  /** The owner set this member a credit allowance; without one the member spends from the organisation. */
  hasCreditLimit: z.boolean(),
  /** What is left of the allowance, in millicredits; null without a limit. */
  allowanceMc: z.number().int().nullable(),
  /** The allowance is topped back up to this on the first day of each month; null: set by hand only. */
  monthlyAllowanceMc: z.number().int().nullable(),
});
export type TeamMember = z.infer<typeof teamMemberSchema>;

const personName = z.string().trim().min(1, 'Bạn nhập tên.').max(80);

export const createMemberRequestSchema = z.object({ name: personName, email: emailSchema });
export type CreateMemberRequest = z.infer<typeof createMemberRequestSchema>;

export const updateMemberRequestSchema = z.object({ isDisabled: z.boolean() });

/** With `resetTotp`, two-step sign-in is removed too: for a lost phone. */
export const resetPasswordRequestSchema = z.object({ resetTotp: z.boolean().default(false) });

/** A temporary password, shown once to the person who made it, to hand over in person. */
export const temporaryPasswordSchema = z.object({
  userId: z.string().uuid(),
  email: z.string(),
  temporaryPassword: z.string(),
  expiresAt: z.string(),
});
export type TemporaryPassword = z.infer<typeof temporaryPasswordSchema>;

export const ORGANIZATION_STATUSES = ['active', 'suspended'] as const;
export const organizationStatusSchema = z.enum(ORGANIZATION_STATUSES);

/** An organisation as the platform admin sees it. No design content: only who and how many. */
export const organizationSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  status: organizationStatusSchema,
  plan: z.string(),
  createdAt: z.string(),
  owner: z
    .object({ id: z.string().uuid(), name: z.string(), email: z.string().nullable(), isDisabled: z.boolean(), hasTotp: z.boolean(), lastLoginAt: z.string().nullable() })
    .nullable(),
  memberCount: z.number().int(),
  lastActiveAt: z.string().nullable(),
  /** The organisation's credit wallet, in millicredits. */
  balanceMc: z.number().int(),
});
export type OrganizationSummary = z.infer<typeof organizationSummarySchema>;

const organizationName = z.string().trim().min(1, 'Bạn nhập tên tổ chức.').max(80);

export const createOrganizationRequestSchema = z.object({ name: organizationName, ownerName: personName, ownerEmail: emailSchema });
export type CreateOrganizationRequest = z.infer<typeof createOrganizationRequestSchema>;

export const createOrganizationResultSchema = z.object({ organization: organizationSummarySchema, owner: temporaryPasswordSchema });
export type CreateOrganizationResult = z.infer<typeof createOrganizationResultSchema>;

export const updateOrganizationRequestSchema = z.object({ name: organizationName, status: organizationStatusSchema }).partial();

/** "Forgot password?": always answered the same way, whether the email has an account or not. */
export const passwordResetRequestSchema = z.object({ email: emailSchema });
export type PasswordResetRequest = z.infer<typeof passwordResetRequestSchema>;

/** The token comes from the link in the email (its #fragment, never sent in a URL to the server). */
export const passwordResetConfirmSchema = z.object({
  token: z.string().trim().regex(/^[\w-]{43}$/, 'Đường dẫn đặt lại mật khẩu không đúng. Bạn mở lại đường dẫn trong thư.'),
  newPassword: newPasswordSchema,
});
export type PasswordResetConfirm = z.infer<typeof passwordResetConfirmSchema>;

/** An organisation's own AI keys (docs/09 section 8, question 4). The key itself never leaves the server. */
export const AI_KEY_PROVIDERS = ['anthropic', 'fal'] as const;
export const aiKeyProviderSchema = z.enum(AI_KEY_PROVIDERS);
export type AiKeyProvider = z.infer<typeof aiKeyProviderSchema>;
export const AI_KEY_LABELS: Record<AiKeyProvider, string> = { anthropic: 'Claude (Anthropic)', fal: 'fal.ai' };

export const aiKeysSchema = z.object({
  /** The last four characters of each key that is set, or null. */
  anthropic: z.string().nullable(),
  fal: z.string().nullable(),
  /** Percent of the normal price charged for work done with the organisation's own keys. */
  ownKeyPercent: z.number().int(),
});
export type AiKeys = z.infer<typeof aiKeysSchema>;

export const setAiKeyRequestSchema = z.object({
  key: z
    .string()
    .trim()
    .min(20, 'Khoá quá ngắn. Bạn dán cả khoá.')
    .max(400)
    .regex(/^[\x21-\x7e]+$/, 'Khoá không có dấu cách hay ký tự lạ. Bạn dán lại đúng khoá.'),
});
export type SetAiKeyRequest = z.infer<typeof setAiKeyRequestSchema>;
