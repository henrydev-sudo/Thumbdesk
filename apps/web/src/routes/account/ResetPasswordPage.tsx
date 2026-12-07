import { MIN_PASSWORD_LENGTH } from '@thumbdesk/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/field';
import { api, errorMessage } from '@/lib/api';
import { navigate } from '@/lib/router';
import { AuthLayout } from './auth-layout';

/**
 * The token from the link's #fragment, kept here once read: the address bar and history lose it
 * at the first read, and React may run a state initialiser twice.
 */
let takenToken: string | null = null;

function takeToken(): string {
  const fromHash = /(?:^#|&)token=([\w-]+)/.exec(window.location.hash)?.[1];
  if (fromHash) takenToken = fromHash;
  if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
  return takenToken ?? '';
}

/** The page the reset email links to: a new password, then back to sign-in. */
export function ResetPasswordPage() {
  const [token] = useState(takeToken);
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const reset = useMutation({ mutationFn: () => api.post<void>('/auth/password-reset/confirm', { token, newPassword: next }) });
  const mismatch = again.length > 0 && next !== again;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!mismatch) reset.mutate();
  };
  const toSignIn = () => navigate('/', { replace: true });
  if (reset.isSuccess) {
    return (
      <AuthLayout title="Password changed" hint="Mọi phiên đăng nhập cũ đã kết thúc. Bạn đăng nhập bằng mật khẩu mới; tài khoản có xác thực 2 bước vẫn cần mã từ điện thoại.">
        <Button variant="primary" className="w-full" onClick={toSignIn}>
          Go to sign in
        </Button>
      </AuthLayout>
    );
  }
  if (!token) {
    return (
      <AuthLayout title="This link does not work" hint="Đường dẫn thiếu mã. Bạn mở lại đúng đường dẫn trong thư, hoặc yêu cầu thư mới ở trang đăng nhập.">
        <Button variant="primary" className="w-full" onClick={toSignIn}>
          Go to sign in
        </Button>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Choose a new password" hint="Đường dẫn dùng được một lần. Sau khi đổi, bạn đăng nhập lại trên mọi máy.">
      <form className="space-y-3" onSubmit={submit}>
        <div>
          <Label htmlFor="reset-new" hint={`Ít nhất ${MIN_PASSWORD_LENGTH} ký tự. Một câu dài dễ nhớ an toàn hơn một từ ngắn khó nhớ.`}>
            New password
          </Label>
          <Input id="reset-new" type="password" autoComplete="new-password" autoFocus required minLength={MIN_PASSWORD_LENGTH} value={next} onChange={(e) => setNext(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="reset-again">New password again</Label>
          <Input id="reset-again" type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} aria-invalid={mismatch} />
          {mismatch && <p className="mt-1 text-xs text-danger">Hai mật khẩu chưa giống nhau.</p>}
        </div>
        {reset.isError && (
          <p role="alert" className="text-sm text-danger">
            {errorMessage(reset.error)}
          </p>
        )}
        <Button type="submit" variant="primary" className="w-full" disabled={reset.isPending || mismatch}>
          {reset.isPending ? 'Saving…' : 'Set new password'}
        </Button>
        <Button variant="ghost" className="w-full" onClick={toSignIn}>
          Back to sign in
        </Button>
      </form>
    </AuthLayout>
  );
}
