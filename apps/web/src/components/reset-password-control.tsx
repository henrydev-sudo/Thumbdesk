import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/field';

/** "Reset password", then a confirmation that can also remove two-step sign-in (a lost phone). */
export function ResetPasswordControl({ name, isPending, onReset }: { name: string; isPending: boolean; onReset: (resetTotp: boolean) => void }) {
  const [isAsking, setIsAsking] = useState(false);
  const [resetTotp, setResetTotp] = useState(false);
  if (!isAsking) {
    return (
      <Button size="sm" variant="ghost" onClick={() => setIsAsking(true)}>
        Reset password
      </Button>
    );
  }
  return (
    <div className="w-72 space-y-2 rounded border border-border-strong bg-surface-2 p-2 text-left">
      <p className="text-xs text-text-2">{name} sẽ bị đăng xuất khỏi mọi máy và phải đăng nhập bằng mật khẩu tạm mới.</p>
      <Checkbox checked={resetTotp} onChange={setResetTotp} label="Also remove two-step sign-in" description="Khi người này mất điện thoại." />
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={isPending}
          onClick={() => {
            onReset(resetTotp);
            setIsAsking(false);
            setResetTotp(false);
          }}
        >
          {isPending ? 'Resetting…' : 'Make a temporary password'}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setIsAsking(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
