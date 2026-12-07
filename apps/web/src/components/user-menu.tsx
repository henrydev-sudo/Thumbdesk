import { ROLE_LABELS } from '@thumbdesk/shared';
import { Coins, Keyboard, LogOut, ShieldCheck, UserRound, Users } from 'lucide-react';
import { openKeyboardShortcuts } from './keyboard-shortcuts';
import { useEffect, useRef, useState } from 'react';
import { accountPath, ADMIN_PATH, Link, teamPath, usagePath } from '@/lib/router';
import { useAccount, useIsAccountsMode, useSignOut } from '@/data/use-session';

/** The person's initials; in accounts mode a menu with the account page and sign-out. */
export function UserMenu({ projectId, fallbackName, fallbackInitials }: { projectId: string | null; fallbackName: string; fallbackInitials: string }) {
  const account = useAccount();
  const isAccounts = useIsAccountsMode();
  const signOut = useSignOut();
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setIsOpen(false);
    };
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && setIsOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [isOpen]);
  const name = account?.name ?? fallbackName;
  const initials = account?.initials ?? fallbackInitials;
  const badge = (
    <span className="flex h-8 w-8 items-center justify-center rounded-full border border-border-strong bg-surface-2 text-xs font-semibold" aria-hidden>
      {initials}
    </span>
  );
  if (!isAccounts || !account) {
    return (
      <div className="flex items-center gap-2" title={name}>
        <span className="whitespace-nowrap text-xs text-text-2">{name}</span>
        {badge}
      </div>
    );
  }
  return (
    <div className="relative" ref={ref}>
      <button type="button" title={name} aria-haspopup="menu" aria-expanded={isOpen} className="flex items-center gap-2 rounded px-1 py-0.5 hover:bg-surface-2" onClick={() => setIsOpen((v) => !v)}>
        <span className="sr-only whitespace-nowrap text-xs text-text-2 2xl:not-sr-only">{name}</span>
        {badge}
      </button>
      {isOpen && (
        <div role="menu" className="absolute right-0 top-10 z-50 w-64 rounded-md border border-border bg-surface p-1 shadow-lg">
          <div className="px-2 py-1.5">
            <p className="truncate text-sm font-medium">{account.name}</p>
            <p className="truncate text-xs text-text-2">{account.email}</p>
            <p className="text-xs text-text-3">
              {ROLE_LABELS[account.role]}
              {account.organization ? ` · ${account.organization.name}` : ''}
            </p>
          </div>
          <div className="my-1 border-t border-border" />
          {account.role === 'org_owner' && (
            <Link role="menuitem" href={teamPath(projectId)} onClick={() => setIsOpen(false)} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-surface-2">
              <Users className="h-3.5 w-3.5" aria-hidden />
              Team
            </Link>
          )}
          {account.role !== 'platform_admin' && (
            <Link role="menuitem" href={usagePath(projectId)} onClick={() => setIsOpen(false)} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-surface-2">
              <Coins className="h-3.5 w-3.5" aria-hidden />
              Usage
            </Link>
          )}
          {account.role === 'platform_admin' && (
            <Link role="menuitem" href={ADMIN_PATH} onClick={() => setIsOpen(false)} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-surface-2">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
              Admin
            </Link>
          )}
          <Link role="menuitem" href={accountPath(projectId)} onClick={() => setIsOpen(false)} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-surface-2">
            <UserRound className="h-3.5 w-3.5" aria-hidden />
            Account and security
          </Link>
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-surface-2"
            onClick={() => {
              setIsOpen(false);
              openKeyboardShortcuts();
            }}
          >
            <Keyboard className="h-3.5 w-3.5" aria-hidden />
            Keyboard shortcuts
          </button>
          <button type="button" role="menuitem" className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-surface-2" onClick={() => signOut.mutate()} disabled={signOut.isPending}>
            <LogOut className="h-3.5 w-3.5" aria-hidden />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
