import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Button } from './button';

const BANNER = {
  info: { icon: Info, cls: 'border-info/40 bg-info/10 text-text' , iconCls: 'text-info' },
  success: { icon: CheckCircle2, cls: 'border-success/40 bg-success/10 text-text', iconCls: 'text-success' },
  warning: { icon: AlertTriangle, cls: 'border-warning/40 bg-warning/10 text-text', iconCls: 'text-warning' },
  danger: { icon: XCircle, cls: 'border-danger/40 bg-danger/10 text-text', iconCls: 'text-danger' },
} as const;

export function Banner({ tone, children, action, className }: { tone: keyof typeof BANNER; children: ReactNode; action?: ReactNode; className?: string }) {
  const { icon: Icon, cls, iconCls } = BANNER[tone];
  return (
    <div role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'} className={cn('flex items-center gap-2 rounded border px-3 py-2 text-sm', cls, className)}>
      <Icon className={cn('h-4 w-4 shrink-0', iconCls)} aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded bg-surface-2', className)} aria-hidden />;
}

export function SkeletonRows({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('space-y-2', className)} aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-8 w-full" />
      ))}
    </div>
  );
}

/** Empty list: one sentence and one action. */
export function EmptyState({ text, action, className }: { text: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 rounded border border-dashed border-border-strong px-3 py-4 text-center text-xs text-text-2', className)}>
      <p>{text}</p>
      {action}
    </div>
  );
}

/** Failed list: cause and retry. */
export function ErrorState({ message, onRetry, className }: { message: string; onRetry?: () => void; className?: string }) {
  return (
    <Banner
      tone="danger"
      className={className}
      action={
        onRetry && (
          <Button size="sm" variant="outline" onClick={onRetry}>
            Retry
          </Button>
        )
      }
    >
      {message}
    </Banner>
  );
}

export function ProgressBar({ value, tone = 'accent', className }: { value: number; tone?: 'accent' | 'success' | 'warning'; className?: string }) {
  const bar = tone === 'success' ? 'bg-success' : tone === 'warning' ? 'bg-warning' : 'bg-accent';
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-surface-2', className)} role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn('h-full rounded-full transition-[width]', bar)} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  );
}
