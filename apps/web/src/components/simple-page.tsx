import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Logo } from '@/components/app-bar';
import { CreditChip } from '@/components/credit-chip';
import { UserMenu } from '@/components/user-menu';
import { Link } from '@/lib/router';

/** A page outside the four screens (Team, Admin): logo, an optional way back, the user menu. */
export function SimplePage({ back, title, subtitle, children }: { back?: { href: string; label: string } | null; title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-[52px] shrink-0 items-center gap-4 border-b border-border bg-surface px-4">
        <Logo />
        {back && (
          <Link href={back.href} className="flex h-8 items-center gap-1 rounded px-2 text-sm text-text-2 hover:bg-surface-2 hover:text-text">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {back.label}
          </Link>
        )}
        <div className="ml-auto flex items-center gap-2">
          <CreditChip projectId={null} />
          <UserMenu projectId={null} fallbackName="" fallbackInitials="" />
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-4 overflow-auto p-6">
        <div>
          <h1 className="text-lg font-semibold">{title}</h1>
          {subtitle && <p className="text-sm text-text-2">{subtitle}</p>}
        </div>
        {children}
      </main>
    </div>
  );
}
