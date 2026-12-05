import { cn } from '@/lib/cn';

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info' | 'muted';

const DOT: Record<Tone, string> = {
  neutral: 'bg-text',
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
  muted: 'bg-text-3',
};

/** Status is a dot plus a text label, never colour alone. */
export function StatusDot({ tone, label, className, isPulsing }: { tone: Tone; label: string; className?: string; isPulsing?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs', className)}>
      <span className={cn('h-2 w-2 shrink-0 rounded-full', DOT[tone], isPulsing && 'animate-pulse')} aria-hidden />
      <span>{label}</span>
    </span>
  );
}

export function Dot({ tone, className }: { tone: Tone; className?: string }) {
  return <span className={cn('inline-block h-2 w-2 shrink-0 rounded-full', DOT[tone], className)} aria-hidden />;
}
