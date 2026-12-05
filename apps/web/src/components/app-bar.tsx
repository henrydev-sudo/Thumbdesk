import { useHealth, versionLabel } from '@/data/use-health';
import type { ProjectSummary } from '@thumbdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { Link, navigate, screenPath, SCREENS, standardsPath, type Screen } from '@/lib/router';
import { useRecentProjects } from '@/data/use-project';
import { keys } from '@/data/keys';

const LABELS: Record<Screen, string> = { resources: 'Resources', design: 'Design', evaluate: 'Evaluate', export: 'Export' };

export function Logo() {
  const health = useHealth();
  return (
    <span className="flex items-center gap-2" title={health.data ? versionLabel(health.data) : undefined}>
      <svg aria-hidden width="24" height="24" viewBox="0 0 24 24">
        <rect x="1" y="4" width="22" height="16" rx="4" fill="#E040C8" />
        <path d="M10 9v6l5-3z" fill="#0F1419" />
      </svg>
      <span className="text-sm font-semibold">ThumbDesk</span>
    </span>
  );
}

function RecentMenu({ fileName }: { fileName: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const recent = useRecentProjects();
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: () => api.post<{ id: string }>('/projects', {}),
    onSuccess: (project) => {
      void queryClient.invalidateQueries({ queryKey: keys.projects });
      setIsOpen(false);
      navigate(screenPath(project.id, 'resources'));
    },
  });

  useEffect(() => {
    if (!isOpen) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setIsOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setIsOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [isOpen]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className="flex h-8 max-w-56 items-center gap-1.5 rounded px-2 text-sm text-text-2 hover:bg-surface-2 hover:text-text"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((v) => !v)}
      >
        <span className="num truncate">{fileName}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden />
      </button>
      {isOpen && (
        <div role="menu" className="absolute left-0 top-9 z-50 w-72 rounded-card border border-border bg-surface p-1 shadow-none">
          <p className="px-2 pb-1 pt-1.5 text-xs text-text-3">Recent</p>
          {recent.isLoading && <p className="px-2 py-1.5 text-xs text-text-2">Loading…</p>}
          {recent.isError && <p className="px-2 py-1.5 text-xs text-danger">{errorMessage(recent.error)}</p>}
          {recent.data?.map((p: ProjectSummary) => (
            <Link
              key={p.id}
              role="menuitem"
              href={screenPath(p.id, 'resources')}
              onClick={() => setIsOpen(false)}
              className="flex items-center justify-between gap-2 rounded px-2 py-1.5 text-sm hover:bg-surface-2"
            >
              <span className="num truncate">{p.fileName}</span>
              <span className="shrink-0 text-xs text-text-3">{formatDateTime(p.updatedAt)}</span>
            </Link>
          ))}
          <div className="my-1 border-t border-border" />
          <button type="button" role="menuitem" className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-surface-2" onClick={() => create.mutate()} disabled={create.isPending}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            New project
          </button>
          {create.isError && <p className="px-2 py-1 text-xs text-danger">{errorMessage(create.error)}</p>}
        </div>
      )}
    </div>
  );
}

export function AppBar({ projectId, fileName, screen, userInitials, userName }: { projectId: string; fileName: string; screen: Screen; userInitials: string; userName: string }) {
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-4 border-b border-border bg-surface px-4">
      <div className="flex min-w-0 items-center gap-3">
        <Logo />
        <span className="h-5 w-px bg-border" aria-hidden />
        <RecentMenu fileName={fileName} />
      </div>
      <nav aria-label="Steps" className="flex flex-1 items-center justify-center gap-1">
        {SCREENS.map((s, i) => {
          const isCurrent = s === screen;
          return (
            <div key={s} className="flex items-center gap-1">
              <Link
                href={screenPath(projectId, s)}
                aria-current={isCurrent ? 'step' : undefined}
                className={cn('flex h-8 items-center gap-2 rounded px-3 text-sm', isCurrent ? 'bg-accent-soft font-medium text-accent' : 'text-text-2 hover:bg-surface-2 hover:text-text')}
              >
                <span className={cn('num flex h-5 w-5 items-center justify-center rounded-full text-xs', isCurrent ? 'bg-accent text-on-accent' : 'border border-border-strong')}>{i + 1}</span>
                {LABELS[s]}
              </Link>
              {i < SCREENS.length - 1 && <ChevronRight className="h-3 w-3 text-text-3" aria-hidden />}
            </div>
          );
        })}
      </nav>
      <Link href={standardsPath(null, projectId)} className="flex h-8 items-center rounded px-3 text-sm text-text-2 hover:bg-surface-2 hover:text-text">
        Standards
      </Link>
      <div className="flex items-center gap-2" title={userName}>
        <span className="text-xs text-text-2">{userName}</span>
        <span className="flex h-8 w-8 items-center justify-center rounded-full border border-border-strong bg-surface-2 text-xs font-semibold" aria-hidden>
          {userInitials}
        </span>
      </div>
    </header>
  );
}
