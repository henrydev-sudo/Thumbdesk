import type { LoginResult, SessionInfo } from '@thumbdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/field';
import { api, errorMessage } from '@/lib/api';
import { resetForNewSession, useSessionInfo } from '@/data/use-session';
import { AuthLayout } from './auth-layout';
import { ForgotPasswordForm } from './forgot-password-form';

/** Email and password, then the 6-digit code when the account has two-step sign-in. */
export function SignInPage() {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [isForgot, setIsForgot] = useState(false);
  const canResetByEmail = useSessionInfo().data?.canResetByEmail ?? false;
  const signIn = useMutation({
    mutationFn: () => api.post<LoginResult>('/auth/login', { email, password, ...(needsCode ? { code } : {}) }),
    onSuccess: async (result) => {
      if (result.status === 'code_required') {
        setNeedsCode(true);
        return;
      }
      resetForNewSession(queryClient, await api.get<SessionInfo>('/auth/session'));
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    signIn.mutate();
  };
  if (isForgot) {
    return (
      <AuthLayout title="Reset your password" hint="Bạn nhập email đăng nhập. ThumbDesk gửi đường dẫn đặt mật khẩu mới tới email đó.">
        <ForgotPasswordForm initialEmail={email} onBack={() => setIsForgot(false)} />
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Sign in to ThumbDesk" hint={needsCode ? 'Bạn mở ứng dụng xác thực trên điện thoại và nhập mã 6 số. Mất điện thoại thì nhập một mã dự phòng.' : 'Bạn dùng email và mật khẩu chủ tổ chức hoặc người quản lý đã gửi.'}>
      <form className="space-y-3" onSubmit={submit}>
        {!needsCode ? (
          <>
            <div>
              <Label htmlFor="sign-in-email">Email</Label>
              <Input id="sign-in-email" type="email" autoComplete="username" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="sign-in-password">Password</Label>
              <Input id="sign-in-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
          </>
        ) : (
          <div>
            <Label htmlFor="sign-in-code">Code</Label>
            <Input id="sign-in-code" inputMode="text" autoComplete="one-time-code" autoFocus required maxLength={11} className="num tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} />
          </div>
        )}
        {signIn.isError && (
          <p role="alert" className="text-sm text-danger">
            {errorMessage(signIn.error)}
          </p>
        )}
        <Button type="submit" variant="primary" className="w-full" disabled={signIn.isPending}>
          {signIn.isPending ? 'Signing in…' : needsCode ? 'Check code and sign in' : 'Sign in'}
        </Button>
        {!needsCode && canResetByEmail && (
          <Button variant="ghost" className="w-full" onClick={() => setIsForgot(true)}>
            Forgot password?
          </Button>
        )}
        {needsCode && (
          <Button
            variant="ghost"
            className="w-full"
            onClick={() => {
              setNeedsCode(false);
              setCode('');
              signIn.reset();
            }}
          >
            Use another account
          </Button>
        )}
      </form>
    </AuthLayout>
  );
}
