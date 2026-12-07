import type { OrganizationSummary, TemporaryPassword } from '@thumbdesk/shared';
import { useState, type FormEvent } from 'react';
import { ResetPasswordControl } from '@/components/reset-password-control';
import { SimplePage } from '@/components/simple-page';
import { TemporaryPasswordNotice } from '@/components/temporary-password-notice';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { EmptyState, ErrorState, SkeletonRows } from '@/components/ui/feedback';
import { Input, Label } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { errorMessage } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/format';
import { CreditsControl } from './credits-control';
import { PricesCard } from './prices-card';
import { RevenueCard } from './revenue-card';
import { useCreateOrganization, useOrganizations, useResetOwnerPassword, useSetOrganizationStatus } from './use-organizations';

function OrganizationRow({ org, onIssued }: { org: OrganizationSummary; onIssued: (issued: TemporaryPassword, title: string) => void }) {
  const setStatus = useSetOrganizationStatus();
  const reset = useResetOwnerPassword();
  const [isConfirming, setIsConfirming] = useState(false);
  const isActive = org.status === 'active';
  const error = setStatus.error ?? reset.error;
  return (
    <tr className="border-t border-border align-top">
      <td className="py-2 pr-3">
        <p className="text-sm font-medium">{org.name}</p>
        <p className="text-xs text-text-3">Since {formatDate(org.createdAt)}</p>
      </td>
      <td className="py-2 pr-3">
        {org.owner ? (
          <>
            <p className="text-sm">{org.owner.name}</p>
            <p className="text-xs text-text-2">{org.owner.email}</p>
            {!org.owner.hasTotp && <StatusDot tone="warning" label="Two-step not set up yet" />}
          </>
        ) : (
          <StatusDot tone="warning" label="No owner" />
        )}
      </td>
      <td className="num py-2 pr-3 text-sm">{org.memberCount}</td>
      <td className="py-2 pr-3">
        <CreditsControl org={org} />
      </td>
      <td className="whitespace-nowrap py-2 pr-3">
        <StatusDot tone={isActive ? 'success' : 'danger'} label={isActive ? 'Active' : 'Suspended'} />
      </td>
      <td className="num whitespace-nowrap py-2 pr-3 text-xs text-text-2">{org.lastActiveAt ? formatDateTime(org.lastActiveAt) : 'Never'}</td>
      <td className="py-2 text-right">
        <div className="flex flex-col items-end gap-1">
          <div className="flex justify-end gap-1">
            {org.owner && (
              <ResetPasswordControl
                name={org.owner.name}
                isPending={reset.isPending}
                onReset={(resetTotp) => reset.mutate({ id: org.id, resetTotp }, { onSuccess: (issued) => onIssued(issued, `New temporary password for ${org.owner?.name ?? 'the owner'} (${org.name})`) })}
              />
            )}
            {isActive && !isConfirming ? (
              <Button size="sm" variant="ghost" className="text-danger hover:bg-danger/10 hover:text-danger" onClick={() => setIsConfirming(true)}>
                Suspend
              </Button>
            ) : isActive ? (
              <div className="w-64 space-y-2 rounded border border-border-strong bg-surface-2 p-2 text-left">
                <p className="text-xs text-text-2">Mọi người của {org.name} bị đăng xuất và không đăng nhập được cho tới khi bạn mở lại. Dữ liệu được giữ nguyên.</p>
                <div className="flex gap-2">
                  <Button size="sm" className="border-danger/60 text-danger hover:bg-danger/10" disabled={setStatus.isPending} onClick={() => setStatus.mutate({ id: org.id, status: 'suspended' }, { onSettled: () => setIsConfirming(false) })}>
                    Suspend {org.name}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setIsConfirming(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <Button size="sm" variant="ghost" disabled={setStatus.isPending} onClick={() => setStatus.mutate({ id: org.id, status: 'active' })}>
                Reopen
              </Button>
            )}
          </div>
          {error && <p className="text-xs text-danger">{errorMessage(error)}</p>}
        </div>
      </td>
    </tr>
  );
}

function NewOrganizationForm({ onIssued }: { onIssued: (issued: TemporaryPassword, title: string) => void }) {
  const create = useCreateOrganization();
  const [name, setName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  return (
    <form
      className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        create.mutate(
          { name, ownerName, ownerEmail },
          {
            onSuccess: (r) => {
              onIssued(r.owner, `${r.organization.name} is ready: owner ${ownerName}`);
              setName('');
              setOwnerName('');
              setOwnerEmail('');
            },
          },
        );
      }}
    >
      <div>
        <Label htmlFor="org-name">Organisation name</Label>
        <Input id="org-name" required maxLength={80} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div>
        <Label htmlFor="org-owner-name">Owner name</Label>
        <Input id="org-owner-name" required maxLength={80} autoComplete="off" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
      </div>
      <div>
        <Label htmlFor="org-owner-email">Owner email</Label>
        <Input id="org-owner-email" type="email" required autoComplete="off" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} />
      </div>
      <Button type="submit" variant="primary" disabled={create.isPending}>
        {create.isPending ? 'Creating…' : 'Create organisation'}
      </Button>
      {create.isError && <p className="col-span-4 text-sm text-danger">{errorMessage(create.error)}</p>}
    </form>
  );
}

/** The platform admin's page: customer organisations, their owners and credits, prices, and cost against revenue. */
export function AdminPage() {
  const organizations = useOrganizations();
  const [issued, setIssued] = useState<{ password: TemporaryPassword; title: string } | null>(null);
  const onIssued = (password: TemporaryPassword, title: string) => setIssued({ password, title });
  return (
    <SimplePage title="Admin" subtitle="Tổ chức khách hàng. Trang này không mở được nội dung thiết kế của khách.">
      {issued && <TemporaryPasswordNotice issued={issued.password} title={issued.title} onDone={() => setIssued(null)} />}
      <Card>
        <CardHeader title="New organisation" hint="Chủ tổ chức nhận mật khẩu tạm từ bạn, rồi tự đặt mật khẩu mới và bật xác thực 2 bước." />
        <NewOrganizationForm onIssued={onIssued} />
      </Card>
      <Card>
        <CardHeader title="Organisations" hint={organizations.data ? `${organizations.data.length}` : undefined} />
        {organizations.isPending ? (
          <SkeletonRows rows={3} />
        ) : organizations.isError ? (
          <ErrorState message={errorMessage(organizations.error)} onRetry={() => void organizations.refetch()} />
        ) : organizations.data.length === 0 ? (
          <EmptyState
            text="Chưa có tổ chức nào. Bạn tạo tổ chức đầu tiên cho khách."
            action={
              <Button size="sm" onClick={() => document.getElementById('org-name')?.focus()}>
                New organisation
              </Button>
            }
          />
        ) : (
          <table className="w-full">
            <thead>
              <tr className="text-left text-xs text-text-3">
                <th className="whitespace-nowrap pb-1 pr-3 font-normal">Organisation</th>
                <th className="whitespace-nowrap pb-1 pr-3 font-normal">Owner</th>
                <th className="whitespace-nowrap pb-1 pr-3 font-normal">People</th>
                <th className="whitespace-nowrap pb-1 pr-3 font-normal">Credits</th>
                <th className="whitespace-nowrap pb-1 pr-3 font-normal">Status</th>
                <th className="whitespace-nowrap pb-1 pr-3 font-normal">Last sign-in</th>
                <th className="pb-1 font-normal">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {organizations.data.map((o) => (
                <OrganizationRow key={o.id} org={o} onIssued={onIssued} />
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <RevenueCard />
      <PricesCard />
    </SimplePage>
  );
}
