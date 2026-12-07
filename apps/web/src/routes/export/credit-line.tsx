import { formatCredits, type ProjectCredits } from '@thumbdesk/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/**
 * What this thumbnail used (docs/09 section 4.5): "0.28 credit (≈ 0.28 USD)", by agent. Shown
 * only where credits are counted; failed, stopped and simulated runs cost nothing.
 */
export function CreditLine({ projectId }: { projectId: string }) {
  const credits = useQuery({ queryKey: ['credits', 'project', projectId], queryFn: () => api.get<ProjectCredits>(`/projects/${projectId}/credits`) });
  if (!credits.data?.isBillingOn) return null;
  const { totalMc, byAgent } = credits.data;
  return (
    <>
      <dt className="text-text-2">Credits</dt>
      <dd>
        <span className="num text-xs">
          {formatCredits(totalMc)} credit (≈ {formatCredits(totalMc)} USD)
        </span>
        {byAgent.length > 0 && (
          <span className="block text-[11px] text-text-3">
            {byAgent.map((a) => `${a.label} ${formatCredits(a.amountMc)}${a.count > 1 ? ` (${a.count}×)` : ''}`).join(' · ')}
          </span>
        )}
      </dd>
    </>
  );
}
