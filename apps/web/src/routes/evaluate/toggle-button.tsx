import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** An on/off button for a view option (outline; tinted while on). */
export function ToggleButton({ isOn, onChange, children }: { isOn: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={isOn} onClick={() => onChange(!isOn)} className={cn('h-8 rounded border px-2.5 text-xs', isOn ? 'border-accent bg-accent-soft text-accent' : 'border-border-strong text-text-2 hover:text-text')}>
      {children}
    </button>
  );
}
