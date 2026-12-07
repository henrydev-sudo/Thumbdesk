import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';

export function Card({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('rounded-card border border-border bg-surface p-4', className)} {...props} />;
}

export function CardHeader({ title, hint, action, step }: { title: ReactNode; hint?: ReactNode; action?: ReactNode; step?: number }) {
  return (
    <header className="mb-3 flex items-start gap-3">
      {step !== undefined && (
        <span className="num mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border-strong text-xs text-text-2">{step}</span>
      )}
      <div className="min-w-0 flex-1">
        <h2 className="text-lg font-semibold">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-text-2">{hint}</p>}
      </div>
      {action}
    </header>
  );
}
