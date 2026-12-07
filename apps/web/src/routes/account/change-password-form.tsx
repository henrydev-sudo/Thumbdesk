import { MIN_PASSWORD_LENGTH, type Account } from '@thumbdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/field';
import { api, errorMessage } from '@/lib/api';
import { setAccount } from '@/data/use-session';

/** Current password, new password twice. Every other signed-in browser is signed out. */
export function ChangePasswordForm({ isPrimary, onDone }: { isPrimary: boolean; onDone?: () => void }) {
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const change = useMutation({
    mutationFn: () => api.post<Account>('/auth/password', { currentPassword: current, newPassword: next }),
    onSuccess: (account) => {
      setCurrent('');
      setNext('');
      setAgain('');
      setAccount(queryClient, account);
      onDone?.();
    },
  });
  const mismatch = again.length > 0 && next !== again;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!mismatch) change.mutate();
  };
  return (
    <form className="space-y-3" onSubmit={submit}>
      <div>
        <Label htmlFor="password-current">Current password</Label>
        <Input id="password-current" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
      </div>
      <div>
        <Label htmlFor="password-new" hint={`Ít nhất ${MIN_PASSWORD_LENGTH} ký tự. Một câu dài dễ nhớ an toàn hơn một từ ngắn khó nhớ.`}>
          New password
        </Label>
        <Input id="password-new" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} value={next} onChange={(e) => setNext(e.target.value)} />
      </div>
      <div>
        <Label htmlFor="password-again">New password again</Label>
        <Input id="password-again" type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} aria-invalid={mismatch} />
        {mismatch && <p className="pt-1 text-xs text-danger">Hai lần nhập chưa giống nhau.</p>}
      </div>
      {change.isError && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(change.error)}
        </p>
      )}
      {change.isSuccess && !onDone && <p className="text-sm text-success">Đã đổi mật khẩu. Các máy khác đã được đăng xuất.</p>}
      <Button type="submit" variant={isPrimary ? 'primary' : 'outline'} className={isPrimary ? 'w-full' : undefined} disabled={change.isPending || mismatch}>
        {change.isPending ? 'Saving…' : 'Change password'}
      </Button>
    </form>
  );
}
