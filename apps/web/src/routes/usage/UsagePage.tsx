import { formatCredits, type UsageGroup } from '@thumbdesk/shared';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { SimplePage } from '@/components/simple-page';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { EmptyState, ErrorState, SkeletonRows } from '@/components/ui/feedback';
import { Input, Label } from '@/components/ui/field';
import { useCreditSummary } from '@/components/use-credits';
import { errorMessage } from '@/lib/api';
import { navigate, screenPath, useSearchParam } from '@/lib/router';
import { useAccount } from '@/data/use-session';
import { rangeQuery, useUsage, type UsageRange } from './use-usage';

const DAY_MS = 24 * 60 * 60 * 1000;

function lastDays(days: number): UsageRange {
  const to = new Date();
  return { from: new Date(to.getTime() - (days - 1) * DAY_MS).toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

/** One breakdown: a label, how many jobs, the credits, and a bar for the share. */
function GroupTable({ title, groups, totalMc, emptyText }: { title: string; groups: UsageGroup[]; totalMc: number; emptyText: string }) {
  return (
    <Card>
      <CardHeader title={title} />
      {groups.length === 0 ? (
        <p className="text-xs text-text-2">{emptyText}</p>
      ) : (
        <table className="w-full">
          <thead>
            <tr className="text-left text-xs text-text-3">
              <th className="pb-1 pr-3 font-normal">Name</th>
              <th className="w-16 pb-1 pr-3 text-right font-normal">Jobs</th>
              <th className="w-28 pb-1 pr-3 text-right font-normal">Credits</th>
              <th className="w-32 pb-1 font-normal">
                <span className="sr-only">Share</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.key} className="border-t border-border">
                <td className="max-w-0 truncate py-1.5 pr-3 text-sm" title={g.label}>
                  {g.label}
                </td>
                <td className="num py-1.5 pr-3 text-right text-xs text-text-2">{g.count}</td>
                <td className="num py-1.5 pr-3 text-right text-sm">{formatCredits(g.amountMc)}</td>
                <td className="py-1.5">
                  <div className="h-1.5 rounded bg-surface-2">
                    <div className="h-1.5 rounded bg-text-3" style={{ width: `${totalMc > 0 ? Math.max(2, (g.amountMc / totalMc) * 100) : 0}%` }} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

/**
 * The Usage page (docs/09 section 4.5): a member sees their own work by day, project and agent;
 * the owner sees everyone's, also by member and channel, and downloads it as CSV.
 */
export function UsagePage() {
  const account = useAccount();
  const from = useSearchParam('from');
  const [range, setRange] = useState<UsageRange>(() => lastDays(30));
  const usage = useUsage(range);
  const credits = useCreditSummary();
  const isOwner = account?.role === 'org_owner';
  const report = usage.data;
  const empty = 'Chưa dùng credit nào trong khoảng này.';
  const csvHref = `/api/usage.csv?${rangeQuery(range)}`;

  const balance = credits.data?.isBillingOn
    ? isOwner
      ? `Organization balance ${formatCredits(credits.data.organizationBalanceMc)} credit`
      : credits.data.allowanceMc === null
        ? `You spend from the organization: ${formatCredits(credits.data.spendableMc)} credit left`
        : `Your allowance: ${formatCredits(credits.data.allowanceMc)} credit left`
    : undefined;

  return (
    <SimplePage back={{ href: from ? screenPath(from, 'resources') : '/', label: 'Back to the project' }} title={isOwner ? 'Usage · organization' : 'Usage · your work'} subtitle={balance}>
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <Label htmlFor="usage-from">From</Label>
            <Input id="usage-from" type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange((r) => ({ ...r, from: e.target.value }))} />
          </div>
          <div>
            <Label htmlFor="usage-to">To</Label>
            <Input id="usage-to" type="date" value={range.to} min={range.from} onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: e.target.value }))} />
          </div>
          <div className="ml-auto flex items-end gap-4">
            {report && (
              <p className="text-sm">
                <span className="num text-lg font-semibold">{formatCredits(report.totalMc)}</span> credit · <span className="num">{report.count}</span> {report.count === 1 ? 'job' : 'jobs'}
                <span className="block text-[11px] text-text-3">1 credit = 1 USD</span>
              </p>
            )}
            <a href={csvHref} download className={buttonVariants({ variant: 'primary' })}>
              <Download className="h-4 w-4" aria-hidden />
              Download CSV
            </a>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-text-3">Chỉ tính việc AI chạy thật và chạy xong. Việc lỗi, bị dừng hoặc chạy giả lập không tốn credit.</p>
      </Card>
      {usage.isPending ? (
        <SkeletonRows rows={4} />
      ) : usage.isError ? (
        <ErrorState message={errorMessage(usage.error)} onRetry={() => void usage.refetch()} />
      ) : usage.data.count === 0 ? (
        <EmptyState text={empty} action={<button type="button" className={buttonVariants({ size: 'sm', variant: 'outline' })} onClick={() => (from ? navigate(screenPath(from, 'resources')) : navigate('/'))}>Back to the project</button>} />
      ) : (
        <div className="grid grid-cols-2 gap-4 max-[1100px]:grid-cols-1">
          <GroupTable title="By day" groups={usage.data.byDay} totalMc={usage.data.totalMc} emptyText={empty} />
          <GroupTable title="By agent" groups={usage.data.byAgent} totalMc={usage.data.totalMc} emptyText={empty} />
          <GroupTable title="By project" groups={usage.data.byProject} totalMc={usage.data.totalMc} emptyText={empty} />
          {usage.data.byMember && <GroupTable title="By member" groups={usage.data.byMember} totalMc={usage.data.totalMc} emptyText={empty} />}
          {usage.data.byChannel && <GroupTable title="By channel" groups={usage.data.byChannel} totalMc={usage.data.totalMc} emptyText={empty} />}
        </div>
      )}
    </SimplePage>
  );
}
