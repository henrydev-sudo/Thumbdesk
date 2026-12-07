import { cn } from '@/lib/cn';
import { TOOLS, type ToolId } from './tools';

export function ToolBar({ tool, onTool }: { tool: ToolId; onTool: (t: ToolId) => void }) {
  return (
    <nav aria-label="Tools" className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-border bg-surface py-2">
      {TOOLS.map((t) => {
        const Icon = t.icon;
        const isActive = t.id === tool;
        return (
          <button
            key={t.id}
            type="button"
            aria-label={t.isReady ? t.label : `${t.label} · Coming later`}
            aria-pressed={isActive}
            title={t.isReady ? `${t.label}${t.shortcut ? ` · ${t.shortcut.toUpperCase()}` : ''}` : `${t.label} · Coming later`}
            disabled={!t.isReady}
            onClick={() => onTool(t.id)}
            className={cn(
              'flex h-9 w-9 items-center justify-center rounded border',
              isActive ? 'border-accent bg-accent-soft text-accent' : 'border-transparent text-text-2 hover:bg-surface-2 hover:text-text',
              !t.isReady && 'cursor-not-allowed text-text-3 opacity-50 hover:bg-transparent hover:text-text-3',
            )}
          >
            <Icon className="h-4 w-4" aria-hidden />
          </button>
        );
      })}
    </nav>
  );
}
