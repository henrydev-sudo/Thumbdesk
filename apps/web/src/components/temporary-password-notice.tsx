import type { TemporaryPassword } from '@thumbdesk/shared';
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Banner } from '@/components/ui/feedback';
import { formatDateTime } from '@/lib/format';

/** A temporary password, shown once. The person gets it in person and changes it at first sign-in. */
export function TemporaryPasswordNotice({ issued, title, onDone }: { issued: TemporaryPassword; title: string; onDone: () => void }) {
  const [isCopied, setIsCopied] = useState(false);
  return (
    <Banner
      tone="info"
      action={
        <Button size="sm" onClick={onDone}>
          I handed it over
        </Button>
      }
    >
      <div className="space-y-1.5" role="status">
        <p className="font-medium">{title}</p>
        <p className="text-xs">
          Email <span className="font-medium">{issued.email}</span> · temporary password
        </p>
        <div className="flex items-center gap-2">
          <code className="num rounded bg-surface-2 px-2 py-1 text-sm tracking-wider" data-testid="temporary-password">
            {issued.temporaryPassword}
          </code>
          <Button
            size="sm"
            variant="ghost"
            aria-label="Copy the temporary password"
            onClick={() => {
              void navigator.clipboard?.writeText(issued.temporaryPassword).then(() => setIsCopied(true));
            }}
          >
            {isCopied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
            {isCopied ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <p className="text-xs text-text-2">
          Mật khẩu chỉ hiện một lần và hết hạn lúc {formatDateTime(issued.expiresAt)}. Bạn đưa trực tiếp cho người này; họ sẽ phải đổi mật khẩu khi đăng nhập lần đầu.
        </p>
      </div>
    </Banner>
  );
}
