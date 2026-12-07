import type { ReactNode } from 'react';
import { Banner, ErrorState, Skeleton } from '@/components/ui/feedback';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/api';
import { useSessionInfo, useSignOut } from '@/data/use-session';
import { usePath } from '@/lib/router';
import { AuthLayout } from './auth-layout';
import { ChangePasswordForm } from './change-password-form';
import { ResetPasswordPage } from './ResetPasswordPage';
import { SignInPage } from './SignInPage';
import { TotpSetupFlow } from './totp-setup';
import { useState } from 'react';

function SetupSignOut() {
  const signOut = useSignOut();
  return (
    <Button variant="ghost" className="w-full" onClick={() => signOut.mutate()} disabled={signOut.isPending}>
      Sign out
    </Button>
  );
}

/** Notices about the account since the last sign-in, shown once above the app. */
function Notices({ children }: { children: ReactNode }) {
  const info = useSessionInfo();
  const [isHidden, setIsHidden] = useState(false);
  const notices = info.data?.notices ?? [];
  return (
    <>
      {!isHidden && notices.length > 0 && (
        <Banner
          tone="warning"
          className="m-2 mb-0"
          action={
            <Button size="sm" variant="ghost" onClick={() => setIsHidden(true)}>
              Got it
            </Button>
          }
        >
          {notices.map((n) => n.text).join(' ')}
        </Banner>
      )}
      {children}
    </>
  );
}

/**
 * Shows the app only to a signed-in account that has finished its setup: a new password in
 * place of a temporary one, and two-step sign-in where the role needs it.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const info = useSessionInfo();
  const path = usePath();
  if (info.isError) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <ErrorState message={errorMessage(info.error)} onRetry={() => void info.refetch()} className="max-w-md" />
      </div>
    );
  }
  if (!info.data) {
    return (
      <div className="flex h-full items-center justify-center">
        <Skeleton className="h-8 w-64" />
      </div>
    );
  }
  const account = info.data.account;
  if (!account) return path === '/reset-password' ? <ResetPasswordPage /> : <SignInPage />;
  if (account.mustChangePassword) {
    return (
      <AuthLayout title="Choose your own password" hint="Bạn đang dùng mật khẩu tạm. Bạn đặt mật khẩu riêng để bắt đầu làm việc.">
        <ChangePasswordForm isPrimary />
        <SetupSignOut />
      </AuthLayout>
    );
  }
  if (account.needsTotpSetup) {
    return (
      <AuthLayout title="Set up two-step sign-in" hint="Vai trò của bạn quản lý người và credit, nên cần thêm mã từ điện thoại mỗi lần đăng nhập.">
        <TotpSetupFlow finishLabel="I saved the codes, continue" onFinished={() => undefined} />
        <SetupSignOut />
      </AuthLayout>
    );
  }
  return <Notices>{children}</Notices>;
}
