import type { ReactNode } from 'react';
import { Logo } from '@/components/app-bar';

/** The frame of the sign-in and first-time setup steps: logo, one card in the middle. */
export function AuthLayout({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-[52px] items-center border-b border-border bg-surface px-4">
        <Logo />
      </header>
      <main className="flex flex-1 items-start justify-center overflow-auto p-6 pt-[12vh]">
        <section className="w-full max-w-sm space-y-4 rounded-lg border border-border bg-surface p-6" aria-labelledby="auth-title">
          <div className="space-y-1">
            <h1 id="auth-title" className="text-lg font-semibold">
              {title}
            </h1>
            {hint && <p className="text-sm text-text-2">{hint}</p>}
          </div>
          {children}
        </section>
      </main>
    </div>
  );
}
