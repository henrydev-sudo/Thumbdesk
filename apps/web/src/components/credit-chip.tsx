import { formatCredits } from '@thumbdesk/shared';
import { Link, usagePath } from '@/lib/router';
import { useAccount, useIsAccountsMode } from '@/data/use-session';
import { StatusDot } from './ui/status';
import { useCreditSummary } from './use-credits';

/**
 * The top bar's balance (docs/09 section 4.5): the organisation's wallet for the owner, what
 * the member can spend for a member. A dot and a label; it warns under 10% of the last top-up.
 */
export function CreditChip({ projectId, isCompact = false }: { projectId: string | null; isCompact?: boolean }) {
  const account = useAccount();
  const isAccounts = useIsAccountsMode();
  const isShown = isAccounts && Boolean(account) && account?.role !== 'platform_admin';
  const { data } = useCreditSummary(isShown);
  if (!isShown || !data?.isBillingOn) return null;
  const isOwner = account?.role === 'org_owner';
  const amount = formatCredits(isOwner ? data.organizationBalanceMc : data.spendableMc);
  // In the four screens' bar the space is tight: the amount only; the title says whose it is.
  const label = isOwner && !isCompact ? `Organization ${amount} credit` : `${amount} credit`;
  const whose = isOwner ? `Số dư của tổ chức: ${amount} credit. ` : `Bạn còn dùng được ${amount} credit. `;
  const hint = whose + (data.isLow ? (isOwner ? 'Credit sắp hết. Bạn liên hệ DIGINOVATE để mua thêm.' : 'Credit sắp hết. Bạn nhờ chủ tổ chức cấp thêm.') : 'Bấm để xem credit đã dùng vào việc gì.');
  return (
    <Link href={usagePath(projectId)} title={hint} className="flex h-8 items-center rounded px-2 text-xs text-text-2 hover:bg-surface-2 hover:text-text" data-testid="credit-chip">
      <StatusDot tone={data.isLow ? 'warning' : 'success'} label={data.isLow ? `${label} · low` : label} className="whitespace-nowrap" />
    </Link>
  );
}
