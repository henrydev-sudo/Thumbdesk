import type { TotpEnableResult, TotpSetup } from '@thumbdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/field';
import { api, errorMessage } from '@/lib/api';
import { setAccount } from '@/data/use-session';

/** The 10 recovery codes, shown once, with a copy button. */
export function RecoveryCodes({ codes, onDone, doneLabel }: { codes: string[]; onDone: () => void; doneLabel: string }) {
  const [isCopied, setIsCopied] = useState(false);
  return (
    <div className="space-y-3">
      <p className="text-sm text-text-2">Đây là 10 mã dự phòng, mỗi mã dùng được một lần khi bạn không có điện thoại. Bạn lưu chúng ở nơi an toàn. Các mã chỉ hiện một lần này.</p>
      <ol className="num grid grid-cols-2 gap-x-4 gap-y-1 rounded border border-border bg-surface-2 p-3 text-sm" aria-label="Recovery codes">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ol>
      <div className="flex gap-2">
        <Button
          onClick={() => {
            void navigator.clipboard.writeText(codes.join('\n')).then(() => setIsCopied(true));
          }}
        >
          {isCopied ? 'Copied' : 'Copy codes'}
        </Button>
        <Button variant="primary" onClick={onDone}>
          {doneLabel}
        </Button>
      </div>
    </div>
  );
}

/** Scan the QR code, type one code to prove it works, keep the recovery codes. */
export function TotpSetupFlow({ onFinished, finishLabel }: { onFinished: () => void; finishLabel: string }) {
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [pendingAccount, setPendingAccount] = useState<TotpEnableResult['account'] | null>(null);
  const start = useMutation({ mutationFn: () => api.post<TotpSetup>('/auth/totp/setup', {}) });
  const enable = useMutation({
    mutationFn: () => api.post<TotpEnableResult>('/auth/totp/enable', { code }),
    onSuccess: (result) => {
      setCodes(result.recoveryCodes);
      setPendingAccount(result.account);
    },
  });
  const finish = () => {
    // The account is updated only now, so the codes stay on screen until they are saved.
    if (pendingAccount) setAccount(queryClient, pendingAccount);
    onFinished();
  };
  if (codes) return <RecoveryCodes codes={codes} onDone={finish} doneLabel={finishLabel} />;
  if (!start.data) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-text-2">Bạn cần một ứng dụng xác thực trên điện thoại, ví dụ Google Authenticator hoặc Microsoft Authenticator.</p>
        {start.isError && <p className="text-sm text-danger">{errorMessage(start.error)}</p>}
        <Button variant="primary" onClick={() => start.mutate()} disabled={start.isPending}>
          {start.isPending ? 'Preparing…' : 'Show QR code'}
        </Button>
      </div>
    );
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    enable.mutate();
  };
  return (
    <form className="space-y-3" onSubmit={submit}>
      <p className="text-sm text-text-2">Bạn quét mã QR bằng ứng dụng xác thực, rồi nhập mã 6 số ứng dụng hiện ra.</p>
      <img className="mx-auto w-48 rounded bg-white" alt="QR code to scan with the authenticator app" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(start.data.qrSvg)}`} />
      <details className="text-xs text-text-2">
        <summary className="cursor-pointer">Không quét được? Nhập khoá bằng tay</summary>
        <p className="num mt-1 break-all select-all rounded bg-surface-2 p-2 text-text">{start.data.secret.replace(/(.{4})/g, '$1 ').trim()}</p>
      </details>
      <div>
        <Label htmlFor="totp-code">Code from the app</Label>
        <Input id="totp-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required className="num tracking-widest" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
      </div>
      {enable.isError && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage(enable.error)}
        </p>
      )}
      <Button type="submit" variant="primary" className="w-full" disabled={enable.isPending || code.length !== 6}>
        {enable.isPending ? 'Checking…' : 'Turn on two-step sign-in'}
      </Button>
    </form>
  );
}
