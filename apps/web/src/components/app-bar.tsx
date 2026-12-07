import { useHealth, versionLabel } from '@/data/use-health';
import type { ProjectSummary } from '@thumbdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, CopyPlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { agentsPath, Link, navigate, screenPath, SCREENS, standardsPath, useRoute, type Screen } from '@/lib/router';
import { useRecentProjects } from '@/data/use-project';
import { keys } from '@/data/keys';
import { copySourceNote, useCopyDesign } from '@/data/use-reuse';
import { AiStatus } from './ai-status';
import { CreditChip } from './credit-chip';
import { UserMenu } from './user-menu';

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
  // One row at a time is being renamed or waits for the remove confirmation.
  const [rowAction, setRowAction] = useState<{ id: string; kind: 'rename' | 'remove' | 'copy' } | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const route = useRoute();
  const currentId = route.name === 'project' ? route.projectId : null;
  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => api.patch<{ id: string }>(`/projects/${id}`, { fileName: name }),
    onSuccess: (project) => {
      void queryClient.invalidateQueries({ queryKey: keys.projects });
      void queryClient.invalidateQueries({ queryKey: keys.project(project.id) });
      setRowAction(null);
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete<void>(`/projects/${id}`),
    onSuccess: (_result, id) => {
      // Out of the list right away, so "/" does not open the project that was just removed.
      queryClient.setQueryData<ProjectSummary[]>(keys.projects, (list) => list?.filter((p) => p.id !== id));
      void queryClient.invalidateQueries({ queryKey: keys.projects });
      setRowAction(null);
      if (id === currentId) {
        setIsOpen(false);
        navigate('/');
      }
    },
  });

  const startRename = (p: ProjectSummary) => {
    rename.reset();
    setNameDraft(p.fileName);
    setRowAction({ id: p.id, kind: 'rename' });
  };
  const copy = useCopyDesign();
  const startCopy = (p: ProjectSummary) => {
    copy.reset();
    setRowAction({ id: p.id, kind: 'copy' });
  };
  const startRemove = (p: ProjectSummary) => {
    remove.reset();
    setRowAction({ id: p.id, kind: 'remove' });
  };
  const submitRename = (e: FormEvent, p: ProjectSummary) => {
    e.preventDefault();
    const name = nameDraft.trim();
    if (!name) return;
    if (name === p.fileName) return setRowAction(null);
    rename.mutate({ id: p.id, name });
  };

  useEffect(() => {
    if (!isOpen) setRowAction(null);
  }, [isOpen]);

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
    <div ref={ref} className="relative min-w-0 max-w-56">
      <button
        type="button"
        className="flex h-8 w-full items-center gap-1.5 rounded px-2 text-sm text-text-2 hover:bg-surface-2 hover:text-text"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((v) => !v)}
      >
        <span className="num truncate">{fileName}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden />
      </button>
      {isOpen && (
        <div role="menu" className="absolute left-0 top-9 z-50 w-96 rounded-card border border-border bg-surface p-1 shadow-none">
          <p className="px-2 pb-1 pt-1.5 text-xs text-text-3">Recent</p>
          {recent.isLoading && <p className="px-2 py-1.5 text-xs text-text-2">Loading…</p>}
          {recent.isError && <p className="px-2 py-1.5 text-xs text-danger">{errorMessage(recent.error)}</p>}
          {recent.data?.length === 0 && <p className="px-2 py-1.5 text-xs text-text-2">Chưa có dự án nào. Bạn bấm New project để bắt đầu.</p>}
          {recent.data?.map((p: ProjectSummary) =>
            rowAction?.id === p.id && rowAction.kind === 'rename' ? (
              <form key={p.id} onSubmit={(e) => submitRename(e, p)} className="px-1 py-1">
                <div className="flex items-center gap-1">
                  <input
                    autoFocus
                    aria-label="Project name"
                    value={nameDraft}
                    maxLength={80}
                    onChange={(e) => setNameDraft(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onKeyDown={(e) => {
                      if (e.key !== 'Escape') return;
                      // Escape leaves the rename, not the whole menu.
                      e.stopPropagation();
                      setRowAction(null);
                    }}
                    className="num h-7 min-w-0 flex-1 rounded border border-border-strong bg-surface-2 px-2 text-sm text-text"
                  />
                  <button type="submit" className="h-7 shrink-0 rounded border border-border-strong px-2 text-xs hover:bg-surface-2 disabled:text-text-3" disabled={!nameDraft.trim() || rename.isPending}>
                    {rename.isPending ? 'Saving…' : 'Save name'}
                  </button>
                  <button type="button" className="h-7 shrink-0 rounded px-2 text-xs text-text-2 hover:bg-surface-2 hover:text-text" onClick={() => setRowAction(null)}>
                    Cancel
                  </button>
                </div>
                {rename.isError && <p className="px-1 pt-1 text-xs text-danger">{errorMessage(rename.error)}</p>}
              </form>
            ) : rowAction?.id === p.id && rowAction.kind === 'copy' && p.copySource ? (
              <div key={p.id} className="rounded bg-surface-2 px-2 py-1.5">
                <p className="truncate text-sm">
                  Start a new thumbnail from <span className="num">{p.fileName}</span>?
                </p>
                <p className="text-xs text-text-2">{copySourceNote(p.copySource)} Layer, hiệu ứng và chữ được chép, ảnh gốc dùng lại đúng file cũ. Bạn thay ảnh và chữ cho tập mới.</p>
                <div className="mt-1.5 flex gap-1">
                  <button
                    type="button"
                    className="h-7 rounded border border-border-strong px-2 text-xs hover:bg-surface disabled:opacity-60"
                    onClick={() =>
                      copy.mutate(p.id, {
                        onSuccess: () => {
                          setRowAction(null);
                          setIsOpen(false);
                        },
                      })
                    }
                    disabled={copy.isPending}
                  >
                    {copy.isPending ? 'Starting…' : `Start from option ${p.copySource.optionLabel}`}
                  </button>
                  <button type="button" className="h-7 rounded px-2 text-xs text-text-2 hover:bg-surface hover:text-text" onClick={() => setRowAction(null)}>
                    Cancel
                  </button>
                </div>
                {copy.isError && <p className="pt-1 text-xs text-danger">{errorMessage(copy.error)}</p>}
              </div>
            ) : rowAction?.id === p.id && rowAction.kind === 'remove' ? (
              <div key={p.id} className="rounded bg-surface-2 px-2 py-1.5">
                <p className="truncate text-sm">
                  Remove <span className="num">{p.fileName}</span>?
                </p>
                <p className="text-xs text-text-2">Dự án sẽ rời khỏi danh sách này. Ảnh gốc và lịch sử vẫn được giữ.</p>
                <div className="mt-1.5 flex gap-1">
                  <button type="button" className="h-7 rounded border border-danger/60 px-2 text-xs text-danger hover:bg-danger/10 disabled:opacity-60" onClick={() => remove.mutate(p.id)} disabled={remove.isPending}>
                    {remove.isPending ? 'Removing…' : 'Remove project'}
                  </button>
                  <button type="button" className="h-7 rounded px-2 text-xs text-text-2 hover:bg-surface hover:text-text" onClick={() => setRowAction(null)}>
                    Cancel
                  </button>
                </div>
                {remove.isError && <p className="pt-1 text-xs text-danger">{errorMessage(remove.error)}</p>}
              </div>
            ) : (
              <div key={p.id} className="flex items-center rounded hover:bg-surface-2">
                <Link
                  role="menuitem"
                  href={screenPath(p.id, 'resources')}
                  aria-current={p.id === currentId ? 'page' : undefined}
                  title={p.fileName}
                  onClick={() => setIsOpen(false)}
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 px-2 py-1.5 text-sm"
                >
                  <span className={cn('num truncate', p.id === currentId && 'font-medium')}>{p.fileName}</span>
                  <span className="shrink-0 text-xs text-text-3">{formatDateTime(p.updatedAt)}</span>
                </Link>
                {p.copySource && (
                  <button
                    type="button"
                    aria-label={`Start a new thumbnail from ${p.fileName}`}
                    title="Start a new thumbnail from this design"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-text-3 hover:text-text"
                    onClick={() => startCopy(p)}
                  >
                    <CopyPlus className="h-3.5 w-3.5" aria-hidden />
                  </button>
                )}
                <button type="button" aria-label={`Rename ${p.fileName}`} title="Rename" className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-text-3 hover:text-text" onClick={() => startRename(p)}>
                  <Pencil className="h-3.5 w-3.5" aria-hidden />
                </button>
                <button type="button" aria-label={`Remove ${p.fileName}`} title="Remove" className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-text-3 hover:text-danger" onClick={() => startRemove(p)}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
            ),
          )}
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
      <nav aria-label="Steps" className="flex flex-1 shrink-0 items-center justify-center gap-1">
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
      <CreditChip projectId={projectId} isCompact />
      <AiStatus />
      <Link href={standardsPath(null, projectId)} className="flex h-8 items-center rounded px-3 text-sm text-text-2 hover:bg-surface-2 hover:text-text">
        Standards
      </Link>
      <Link href={agentsPath(null, projectId)} className="flex h-8 items-center rounded px-3 text-sm text-text-2 hover:bg-surface-2 hover:text-text">
        Agents
      </Link>
      <UserMenu projectId={projectId} fallbackName={userName} fallbackInitials={userInitials} />
    </header>
  );
}
