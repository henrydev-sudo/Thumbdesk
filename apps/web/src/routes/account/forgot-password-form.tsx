import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/field';
import { api, errorMessage } from '@/lib/api';

/** "Forgot password?": asks for the email; the answer never says whether it has an account. */
export function ForgotPasswordForm({ initialEmail, onBack }: { initialEmail: string; onBack: () => void }) {
  const [email, setEmail] = useState(initialEmail);
  const send = useMutation({ mutationFn: () => api.post<{ isSent: boolean }>('/auth/password-reset/request', { email }) });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send.mutate();
  };
  if (send.isSuccess) {
    return (
      <div className="space-y-3">
        <p role="status" className="text-sm text-text-2">
          Nếu email này có tài khoản ThumbDesk, bạn sẽ nhận thư trong vài phút. Đường dẫn trong thư dùng được một lần, trong 30 phút. Không thấy thư thì bạn xem cả mục thư rác.
        </p>
        <Button variant="outline" className="w-full" onClick={onBack}>
          Back to sign in
        </Button>
      </div>
    );
  }
  return (
    <form className="space-y-3" onSubmit={submit}>
      <div>
        <Label htmlFor="forgot-email">Email</Label>
        <Input id="forgot-email" type="email" autoComplete="username" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      {send.isError && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(send.error)}
        </p>
      )}
      <Button type="submit" variant="primary" className="w-full" disabled={send.isPending}>
        {send.isPending ? 'Sending…' : 'Email me a reset link'}
      </Button>
      <Button variant="ghost" className="w-full" onClick={onBack}>
        Back to sign in
      </Button>
    </form>
  );
}
