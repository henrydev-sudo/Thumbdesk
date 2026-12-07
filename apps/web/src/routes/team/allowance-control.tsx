import { formatCredits, MC_PER_CREDIT, type TeamMember } from '@thumbdesk/shared';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox, Input } from '@/components/ui/field';
import { errorMessage } from '@/lib/api';
import { useSetAllowance } from './use-team';

/**
 * A member's credit allowance (docs/09 section 4.2): no limit, or a balance the owner sets.
 * Setting a balance books the difference; the organisation's wallet pays every run either way.
 */
export function AllowanceControl({ member }: { member: TeamMember }) {
  const set = useSetAllowance();
  const [isOpen, setIsOpen] = useState(false);
  const [hasLimit, setHasLimit] = useState(member.hasCreditLimit);
  const [credits, setCredits] = useState(member.allowanceMc === null ? '' : formatCredits(member.allowanceMc));
  const [isMonthly, setIsMonthly] = useState(member.monthlyAllowanceMc !== null);
  const open = () => {
    set.reset();
    setHasLimit(member.hasCreditLimit);
    setCredits(member.monthlyAllowanceMc !== null ? formatCredits(member.monthlyAllowanceMc) : member.allowanceMc === null ? '' : formatCredits(member.allowanceMc));
    setIsMonthly(member.monthlyAllowanceMc !== null);
    setIsOpen(true);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const balanceMc = Math.round(Number(credits) * MC_PER_CREDIT);
    set.mutate({ id: member.id, limit: hasLimit ? { hasLimit: true, balanceMc, isMonthly } : { hasLimit: false } }, { onSuccess: () => setIsOpen(false) });
  };
  if (!isOpen) {
    return (
      <div className="flex flex-col items-start">
        <span className="num whitespace-nowrap text-xs text-text-2">{member.allowanceMc === null ? 'No limit' : `${formatCredits(member.allowanceMc)} credit left`}</span>
        {member.monthlyAllowanceMc !== null && <span className="num text-xs text-text-3">Refills to {formatCredits(member.monthlyAllowanceMc)} each month</span>}
        <Button size="sm" variant="ghost" className="-ml-2.5" onClick={open}>
          Set allowance
        </Button>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="w-56 space-y-2">
      <Checkbox checked={hasLimit} onChange={setHasLimit} label="Limit this member" description="Bỏ chọn thì nhân viên dùng thẳng credit của tổ chức." />
      {hasLimit && (
        <label className="block text-xs text-text-2">
          Credit left
          <Input type="number" min={0} step={0.001} required inputMode="decimal" value={credits} onChange={(e) => setCredits(e.target.value)} aria-label={`Credit left for ${member.name}`} />
        </label>
      )}
      {hasLimit && <Checkbox checked={isMonthly} onChange={setIsMonthly} label="Refill each month" description="Ngày 1 mỗi tháng, hạn mức về lại số này." />}
      <div className="flex gap-1">
        <Button type="submit" size="sm" variant="outline" disabled={set.isPending}>
          {set.isPending ? 'Saving…' : hasLimit ? `Set to ${credits || '0'} credit${isMonthly ? ' a month' : ''}` : 'Remove the limit'}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setIsOpen(false)}>
          Cancel
        </Button>
      </div>
      {set.isError && <p className="text-xs text-danger">{errorMessage(set.error)}</p>}
    </form>
  );
}
