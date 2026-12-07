import { ROLE_LABELS, type TeamMember, type TemporaryPassword } from '@thumbdesk/shared';
import { useState, type FormEvent } from 'react';
import { ResetPasswordControl } from '@/components/reset-password-control';
import { SimplePage } from '@/components/simple-page';
import { useCreditSummary } from '@/components/use-credits';
import { TemporaryPasswordNotice } from '@/components/temporary-password-notice';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { EmptyState, ErrorState, SkeletonRows } from '@/components/ui/feedback';
import { Input, Label } from '@/components/ui/field';
import { StatusDot, type Tone } from '@/components/ui/status';
import { errorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useSearchParam } from '@/lib/router';
import { useAccount } from '@/data/use-session';
import { AiKeysCard } from './ai-keys-card';
import { AllowanceControl } from './allowance-control';
import { useAddMember, useResetMemberPassword, useSetMemberDisabled, useTeam } from './use-team';

function memberStatus(m: TeamMember): { tone: Tone; label: string } {
  if (m.isDisabled) return { tone: 'danger', label: 'Locked' };
  if (m.mustChangePassword) return { tone: 'warning', label: 'Waiting for first sign-in' };
  return { tone: 'success', label: 'Active' };
}

function MemberRow({ member, onIssued, showsAllowance }: { member: TeamMember; onIssued: (issued: TemporaryPassword, title: string) => void; showsAllowance: boolean }) {
  const lock = useSetMemberDisabled();
  const reset = useResetMemberPassword();
  const status = memberStatus(member);
  const canManage = !member.isYou && member.role === 'member';
  const error = lock.error ?? reset.error;
  return (
    <tr className="border-t border-border align-top">
      <td className="py-2 pr-3">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border-strong bg-surface-2 text-[11px] font-semibold" aria-hidden>
            {member.initials}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">
              {member.name}
              {member.isYou ? <span className="font-normal text-text-3"> · you</span> : null}
            </p>
            <p className="truncate text-xs text-text-2">{member.email}</p>
          </div>
        </div>
      </td>
      <td className="py-2 pr-3 text-sm text-text-2">{ROLE_LABELS[member.role]}</td>
      <td className="whitespace-nowrap py-2 pr-3">
        <StatusDot tone={status.tone} label={status.label} />
      </td>
      <td className="whitespace-nowrap py-2 pr-3">
        <StatusDot tone={member.hasTotp ? 'success' : 'muted'} label={member.hasTotp ? 'On' : 'Off'} />
      </td>
      <td className="num whitespace-nowrap py-2 pr-3 text-xs text-text-2">{member.lastLoginAt ? formatDateTime(member.lastLoginAt) : 'Never'}</td>
      {showsAllowance && <td className="py-2 pr-3">{canManage ? <AllowanceControl member={member} /> : <span className="text-xs text-text-3">Organization wallet</span>}</td>}
      <td className="py-2 text-right">
        {canManage ? (
          <div className="flex flex-col items-end gap-1">
            <div className="flex justify-end gap-1">
              <ResetPasswordControl
                name={member.name}
                isPending={reset.isPending}
                onReset={(resetTotp) => reset.mutate({ id: member.id, resetTotp }, { onSuccess: (issued) => onIssued(issued, `New temporary password for ${member.name}`) })}
              />
              <Button size="sm" variant="ghost" className={member.isDisabled ? undefined : 'text-danger hover:bg-danger/10 hover:text-danger'} disabled={lock.isPending} onClick={() => lock.mutate({ id: member.id, isDisabled: !member.isDisabled })}>
                {member.isDisabled ? 'Unlock' : 'Lock'}
              </Button>
            </div>
            {error && <p className="text-xs text-danger">{errorMessage(error)}</p>}
          </div>
        ) : (
          <span className="inline-block max-w-32 text-xs text-text-3">{member.isYou ? 'Đổi ở trang Account' : '—'}</span>
        )}
      </td>
    </tr>
  );
}

function AddMemberForm({ onIssued }: { onIssued: (issued: TemporaryPassword, title: string) => void }) {
  const add = useAddMember();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  return (
    <form
      className="grid grid-cols-[1fr_1fr_auto] items-end gap-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        add.mutate(
          { name, email },
          {
            onSuccess: (r) => {
              onIssued(r.password, `${r.member.name} can sign in now`);
              setName('');
              setEmail('');
            },
          },
        );
      }}
    >
      <div>
        <Label htmlFor="member-name">Name</Label>
        <Input id="member-name" required maxLength={80} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div>
        <Label htmlFor="member-email">Email</Label>
        <Input id="member-email" type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <Button type="submit" variant="primary" disabled={add.isPending}>
        {add.isPending ? 'Adding…' : 'Add member'}
      </Button>
      {add.isError && <p className="col-span-3 text-sm text-danger">{errorMessage(add.error)}</p>}
    </form>
  );
}

/** The owner's Team page: the organisation's people, adding staff, locking and resetting them. */
export function TeamPage() {
  const account = useAccount();
  const team = useTeam();
  const from = useSearchParam('from');
  const [issued, setIssued] = useState<{ password: TemporaryPassword; title: string } | null>(null);
  const onIssued = (password: TemporaryPassword, title: string) => setIssued({ password, title });
  const staff = team.data?.filter((m) => !m.isYou) ?? [];
  // Allowances exist only where credits are counted.
  const showsAllowance = Boolean(useCreditSummary().data?.isBillingOn);
  return (
    <SimplePage back={{ href: from ? `/projects/${from}/resources` : '/', label: 'Back to the project' }} title="Team" subtitle={account?.organization?.name}>
      {issued && <TemporaryPasswordNotice issued={issued.password} title={issued.title} onDone={() => setIssued(null)} />}
      <Card>
        <CardHeader title="Add a member" hint="Nhân viên nhận mật khẩu tạm từ bạn và tự đặt mật khẩu mới khi đăng nhập lần đầu." />
        <AddMemberForm onIssued={onIssued} />
      </Card>
      <Card>
        <CardHeader title="People" hint={team.data ? `${team.data.length} ${team.data.length === 1 ? 'person' : 'people'}` : undefined} />
        {team.isPending ? (
          <SkeletonRows rows={3} />
        ) : team.isError ? (
          <ErrorState message={errorMessage(team.error)} onRetry={() => void team.refetch()} />
        ) : (
          <>
            <table className="w-full">
              <thead>
                <tr className="text-left text-xs text-text-3">
                  <th className="whitespace-nowrap pb-1 pr-3 font-normal">Person</th>
                  <th className="whitespace-nowrap pb-1 pr-3 font-normal">Role</th>
                  <th className="whitespace-nowrap pb-1 pr-3 font-normal">Status</th>
                  <th className="whitespace-nowrap pb-1 pr-3 font-normal">Two-step</th>
                  <th className="whitespace-nowrap pb-1 pr-3 font-normal">Last sign-in</th>
                  {showsAllowance && <th className="whitespace-nowrap pb-1 pr-3 font-normal">Credit allowance</th>}
                  <th className="pb-1 font-normal">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {team.data.map((m) => (
                  <MemberRow key={m.id} member={m} onIssued={onIssued} showsAllowance={showsAllowance} />
                ))}
              </tbody>
            </table>
            {staff.length === 0 && (
              <EmptyState
                className="mt-3"
                text="Chưa có nhân viên nào. Bạn thêm người đầu tiên để cùng làm thumbnail."
                action={
                  <Button size="sm" onClick={() => document.getElementById('member-name')?.focus()}>
                    Add a member
                  </Button>
                }
              />
            )}
          </>
        )}
      </Card>
      {showsAllowance && <AiKeysCard />}
    </SimplePage>
  );
}
