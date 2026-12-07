import { formatCredits, type OrganizationUsage } from '@thumbdesk/shared';
import { useState } from 'react';
import { Card, CardHeader } from '@/components/ui/card';
import { EmptyState, ErrorState, SkeletonRows } from '@/components/ui/feedback';
import { Input, Label } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { errorMessage } from '@/lib/api';
import { useAdminUsage } from './use-organizations';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Millionths of a USD as dollars: "$0.0062", "$12.40". */
function usd(micro: number): string {
  const dollars = micro / 1_000_000;
  return `$${dollars.toFixed(dollars !== 0 && Math.abs(dollars) < 1 ? 4 : 2)}`;
}

function OrganizationRows({ org }: { org: OrganizationUsage }) {
  // 1 credit = 1 USD: revenue in micro-USD is millicredits times 1,000.
  const margin = org.revenueMc * 1000 - org.costMicroUsd;
  return (
    <>
      <tr className="border-t border-border align-top">
        <td className="py-2 pr-3 text-sm font-medium">{org.name}</td>
        <td className="num py-2 pr-3 text-right text-sm">{formatCredits(org.revenueMc)}</td>
        <td className="num py-2 pr-3 text-right text-sm">{usd(org.costMicroUsd)}</td>
        <td className="num py-2 pr-3 text-right text-sm">{usd(margin)}</td>
        <td className="py-2 pr-3">
          <StatusDot tone={org.isLedgerSound ? 'success' : 'danger'} label={org.isLedgerSound ? 'Ledger checked' : 'Ledger problem'} />
          {org.ledgerProblems.map((p) => (
            <p key={p} className="text-xs text-danger">
              {p}
            </p>
          ))}
          {org.unpricedRuns > 0 && <StatusDot tone="warning" label={`${org.unpricedRuns} runs without a model price`} className="text-text-2" />}
        </td>
      </tr>
      {org.byAgent.map((a) => (
        <tr key={a.key} className="text-xs text-text-2">
          <td className="py-0.5 pl-4 pr-3">
            {a.label}
            {a.count > 0 && <span className="text-text-3"> · {a.count} charged</span>}
          </td>
          <td className="num py-0.5 pr-3 text-right">{formatCredits(a.revenueMc)}</td>
          <td className="num py-0.5 pr-3 text-right">{usd(a.costMicroUsd)}</td>
          <td className="num py-0.5 pr-3 text-right">{usd(a.revenueMc * 1000 - a.costMicroUsd)}</td>
          <td />
        </tr>
      ))}
    </>
  );
}

/** What DIGINOVATE earned against what the models really cost (docs/09 section 4.4), with each ledger's check. */
export function RevenueCard() {
  const [range, setRange] = useState(() => {
    const to = new Date();
    return { from: new Date(to.getTime() - 29 * DAY_MS).toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
  });
  const usage = useAdminUsage(range);
  return (
    <Card>
      <CardHeader title="Cost against revenue" hint="Doanh thu là credit khách đã dùng (1 credit = 1 USD). Chi phí là tiền model theo bảng giá model ở trên, không tính các lần chạy bằng khoá AI riêng của tổ chức; cổng MCP chưa có số." />
      <div className="mb-3 flex gap-3">
        <div>
          <Label htmlFor="revenue-from">From</Label>
          <Input id="revenue-from" type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange((r) => ({ ...r, from: e.target.value }))} />
        </div>
        <div>
          <Label htmlFor="revenue-to">To</Label>
          <Input id="revenue-to" type="date" value={range.to} min={range.from} onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: e.target.value }))} />
        </div>
      </div>
      {usage.isPending ? (
        <SkeletonRows rows={3} />
      ) : usage.isError ? (
        <ErrorState message={errorMessage(usage.error)} onRetry={() => void usage.refetch()} />
      ) : usage.data.organizations.length === 0 ? (
        <EmptyState text="Chưa có tổ chức nào để tính doanh thu." />
      ) : (
        <table className="w-full">
          <thead>
            <tr className="text-left text-xs text-text-3">
              <th className="pb-1 pr-3 font-normal">Organisation</th>
              <th className="w-28 pb-1 pr-3 text-right font-normal">Credits used</th>
              <th className="w-28 pb-1 pr-3 text-right font-normal">Model cost</th>
              <th className="w-28 pb-1 pr-3 text-right font-normal">Margin</th>
              <th className="pb-1 font-normal">Check</th>
            </tr>
          </thead>
          <tbody>
            {usage.data.organizations.map((o) => (
              <OrganizationRows key={o.organizationId} org={o} />
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
