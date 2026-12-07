import { ROLE_LABELS, roleNeedsTotp, type Account } from '@thumbdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Logo } from '@/components/app-bar';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { api, errorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { Link, useSearchParam } from '@/lib/router';
import { setAccount, useAccount, useSignOut } from '@/data/use-session';
import { ChangePasswordForm } from './change-password-form';
import { RecoveryCodes, TotpSetupFlow } from './totp-setup';

function TwoStepCard({ account }: { account: Account }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<'idle' | 'setup' | 'renew' | 'off'>('idle');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [newCodes, setNewCodes] = useState<string[] | null>(null);
  const renew = useMutation({
    mutationFn: () => api.post<{ recoveryCodes: string[] }>('/auth/totp/recovery-codes', { code }),
    onSuccess: (r) => {
      setNewCodes(r.recoveryCodes);
      setCode('');
    },
  });
  const turnOff = useMutation({
    mutationFn: () => api.post<Account>('/auth/totp/disable', { password, code }),
    onSuccess: (a) => {
      setAccount(queryClient, a);
      setMode('idle');
      setCode('');
      setPassword('');
    },
  });
  const isRequired = roleNeedsTotp(account.role);
  return (
    <Card>
      <CardHeader title="Two-step sign-in" hint={isRequired ? 'Bắt buộc với vai trò của bạn.' : 'Khuyến khích bật để tài khoản an toàn hơn.'} />
      <div className="space-y-3">
        <StatusDot tone={account.hasTotp ? 'success' : 'warning'} label={account.hasTotp ? `On · ${account.recoveryCodesLeft} recovery codes left` : 'Off'} />
        {newCodes ? (
          <RecoveryCodes codes={newCodes} doneLabel="I saved the codes" onDone={() => {
            setNewCodes(null);
            setMode('idle');
            void queryClient.invalidateQueries({ queryKey: ['auth', 'session'] });
          }} />
        ) : !account.hasTotp ? (
          mode === 'setup' ? (
            <TotpSetupFlow finishLabel="Done" onFinished={() => setMode('idle')} />
          ) : (
            <Button onClick={() => setMode('setup')}>Set up two-step sign-in</Button>
          )
        ) : mode === 'renew' || mode === 'off' ? (
          <form
            className="space-y-2"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (mode === 'renew') renew.mutate();
              else turnOff.mutate();
            }}
          >
            {mode === 'off' && (
              <div>
                <Label htmlFor="totp-off-password">Password</Label>
                <Input id="totp-off-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
            )}
            <div>
              <Label htmlFor="totp-account-code">Code from the app</Label>
              <Input id="totp-account-code" inputMode="numeric" autoComplete="one-time-code" required className="num tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} />
            </div>
            {(renew.isError || turnOff.isError) && <p className="text-sm text-danger">{errorMessage(renew.error ?? turnOff.error)}</p>}
            <div className="flex gap-2">
              <Button type="submit" className={mode === 'off' ? 'border-danger/60 text-danger hover:bg-danger/10' : undefined} disabled={renew.isPending || turnOff.isPending}>
                {mode === 'renew' ? 'Make new recovery codes' : 'Turn off two-step sign-in'}
              </Button>
              <Button variant="ghost" onClick={() => setMode('idle')}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex gap-2">
            <Button onClick={() => setMode('renew')}>New recovery codes</Button>
            {!isRequired && (
              <Button variant="ghost" onClick={() => setMode('off')}>
                Turn off
              </Button>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

/** The signed-in person's own account: password, two-step sign-in, sign-out. */
export function AccountPage() {
  const account = useAccount();
  const signOut = useSignOut();
  const from = useSearchParam('from');
  if (!account) return null;
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-[52px] shrink-0 items-center gap-4 border-b border-border bg-surface px-4">
        <Logo />
        <Link href={from ? `/projects/${from}/resources` : '/'} className="flex h-8 items-center gap-1 rounded px-2 text-sm text-text-2 hover:bg-surface-2 hover:text-text">
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back to the project
        </Link>
      </header>
      <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 overflow-auto p-6">
        <div>
          <h1 className="text-lg font-semibold">{account.name}</h1>
          <p className="text-sm text-text-2">
            {account.email} · {ROLE_LABELS[account.role]}
            {account.organization ? ` · ${account.organization.name}` : ''}
            {account.lastLoginAt ? ` · signed in ${formatDateTime(account.lastLoginAt)}` : ''}
          </p>
        </div>
        <Card>
          <CardHeader title="Password" hint="Đổi mật khẩu sẽ đăng xuất các máy khác." />
          <div>
            <ChangePasswordForm isPrimary={false} />
          </div>
        </Card>
        <TwoStepCard account={account} />
        <Card>
          <CardHeader title="Sign out" hint="Kết thúc phiên đăng nhập trên máy này." />
          <div>
            <Button onClick={() => signOut.mutate()} disabled={signOut.isPending}>
              {signOut.isPending ? 'Signing out…' : 'Sign out'}
            </Button>
          </div>
        </Card>
      </main>
    </div>
  );
}
