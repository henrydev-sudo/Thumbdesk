import { MAX_TEMPLATES_PER_STANDARD, type Standard, type StandardSummary } from '@thumbdesk/shared';
import { ArrowLeft, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { Link, navigate, screenPath, standardsPath, useSearchParam } from '@/lib/router';
import { useRecentProjects } from '@/data/use-project';
import { Logo } from '@/components/app-bar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorState, Skeleton, SkeletonRows } from '@/components/ui/feedback';
import { Input, Label, Textarea } from '@/components/ui/field';
import { AnalysisCard } from './analysis-card';
import { CriteriaEditor } from './criteria-editor';
import { ReferencesGrid } from './references-grid';
import { TemplatesGrid } from './templates-grid';
import { useCreateStandard, useRemoveStandard, useStandard, useStandardList, useUpdateStandard } from '@/data/use-standards';

function confirmRemove(name: string): boolean {
  return window.confirm(`Xoá chủ đề "${name}" khỏi danh sách? Dự án đã chọn chủ đề này vẫn giữ điểm cũ, nhưng dự án mới không chọn được nữa.`);
}

/** The topic's name as a field with Save and Cancel; Enter saves, Escape cancels. */
function RenameForm({ standardId, name, onDone, className }: { standardId: string; name: string; onDone: () => void; className?: string }) {
  const update = useUpdateStandard(standardId);
  const [value, setValue] = useState(name);
  const trimmed = value.trim();
  const save = () => {
    if (!trimmed || trimmed === name) return onDone();
    update.mutate({ name: trimmed }, { onSuccess: onDone });
  };
  return (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="flex items-center gap-1.5">
        <Input aria-label="Topic name" autoFocus value={value} maxLength={80} className="h-8 min-w-0 flex-1" onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onDone()} />
        <Button type="submit" size="sm" variant="outline" disabled={!trimmed || update.isPending}>
          Save
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone} disabled={update.isPending}>
          Cancel
        </Button>
      </div>
      {update.isError && <p className="mt-1 text-xs text-danger">{errorMessage(update.error)}</p>}
    </form>
  );
}

function Description({ standard }: { standard: Standard }) {
  const update = useUpdateStandard(standard.id);
  const [description, setDescription] = useState(standard.description);
  useEffect(() => setDescription(standard.description), [standard.description]);
  return (
    <Card>
      <Label htmlFor="standard-description" hint="optional">
        What the topic covers
      </Label>
      <Textarea
        id="standard-description"
        className="min-h-8 text-sm"
        rows={2}
        maxLength={1000}
        placeholder="Ví dụ: video phục chế xe cũ, người xem thích thấy trước và sau"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        onBlur={() => description.trim() !== standard.description && update.mutate({ description: description.trim() })}
      />
      <p className="mt-1 text-xs text-text-3">Tự lưu khi bạn bấm ra ngoài ô.</p>
      {update.isError && <p className="mt-2 text-xs text-danger">{errorMessage(update.error)}</p>}
    </Card>
  );
}

function StandardEditor({ standardId, from }: { standardId: string; from: string | null }) {
  const standard = useStandard(standardId);
  const remove = useRemoveStandard();
  const [isRenaming, setIsRenaming] = useState(false);
  useEffect(() => setIsRenaming(false), [standardId]);
  if (standard.isError) return <ErrorState message={errorMessage(standard.error)} onRetry={() => void standard.refetch()} />;
  const s = standard.data;
  if (!s) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-20" />
        <SkeletonRows rows={8} />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          {isRenaming ? <RenameForm standardId={s.id} name={s.name} onDone={() => setIsRenaming(false)} className="max-w-xl" /> : <h1 className="truncate text-xl font-semibold">{s.name}</h1>}
          <p className="mt-1 text-xs text-text-2">
            Version <span className="num">{s.version}</span> · <span className="num">{s.templates.length}</span> design templates · <span className="num">{s.references.length}</span> standard thumbnails · updated {formatDateTime(s.updatedAt)}
          </p>
        </div>
        {!s.isDeleted && (
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setIsRenaming(true)} disabled={isRenaming}>
              <Pencil className="h-3.5 w-3.5" aria-hidden />
              Rename
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="text-danger hover:text-danger"
              disabled={remove.isPending}
              onClick={() => {
                if (!confirmRemove(s.name)) return;
                remove.mutate(s.id, { onSuccess: () => navigate(standardsPath(null, from), { replace: true }) });
              }}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
              Delete topic
            </Button>
          </div>
        )}
      </div>
      {remove.isError && <p className="text-xs text-danger">{errorMessage(remove.error)}</p>}
      {s.isDeleted && <p className="text-xs text-warning">Chủ đề này đã bị xoá khỏi danh sách. Dự án không chọn được nữa.</p>}
      <Description standard={s} />
      <ReferencesGrid standard={s} />
      <AnalysisCard standard={s} isFull={s.templates.length >= MAX_TEMPLATES_PER_STANDARD} />
      <CriteriaEditor key={`${s.id}-${s.version}`} standard={s} />
      <TemplatesGrid standard={s} />
    </div>
  );
}

/** One topic in the left list: open it, rename it in place, or delete it. */
function TopicRow({ topic, isOpen, from }: { topic: StandardSummary; isOpen: boolean; from: string | null }) {
  const remove = useRemoveStandard();
  const [isRenaming, setIsRenaming] = useState(false);
  if (isRenaming) return <RenameForm standardId={topic.id} name={topic.name} onDone={() => setIsRenaming(false)} className="rounded bg-surface-2 p-1.5" />;
  return (
    <div className={cn('group flex items-center gap-0.5 rounded pr-1', isOpen ? 'bg-accent-soft' : 'hover:bg-surface-2')}>
      <Link href={standardsPath(topic.id, from)} aria-current={isOpen ? 'page' : undefined} className={cn('min-w-0 flex-1 px-2 py-1.5 text-sm', isOpen && 'text-accent')}>
        <span className="block truncate">{topic.name}</span>
        <span className="num block text-[11px] text-text-2">
          v{topic.version} · {topic.referenceCount} pictures · {topic.templateCount} templates
        </span>
      </Link>
      <button type="button" aria-label={`Rename ${topic.name}`} title="Rename" className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-text-3 hover:bg-surface hover:text-text" onClick={() => setIsRenaming(true)}>
        <Pencil className="h-3.5 w-3.5" aria-hidden />
      </button>
      <button
        type="button"
        aria-label={`Delete ${topic.name}`}
        title="Delete"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-text-3 hover:bg-surface hover:text-danger"
        disabled={remove.isPending}
        onClick={() => {
          if (!confirmRemove(topic.name)) return;
          remove.mutate(topic.id, { onSuccess: () => isOpen && navigate(standardsPath(null, from), { replace: true }) });
        }}
      >
        <Trash2 className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  );
}

/** Topic standards: per topic, its own list of criteria with points and guidance, and reference pictures. */
export function StandardsPage({ standardId }: { standardId: string | null }) {
  const from = useSearchParam('from');
  const list = useStandardList();
  const recent = useRecentProjects();
  const create = useCreateStandard();
  const [newName, setNewName] = useState('');
  const backTo = from ?? recent.data?.[0]?.id ?? null;
  const first = list.data?.[0];

  // With no topic picked, open the first one.
  useEffect(() => {
    if (!standardId && first) navigate(standardsPath(first.id, from), { replace: true });
  }, [standardId, first, from]);

  const add = () => {
    const name = newName.trim();
    if (!name) return;
    create.mutate(name, {
      onSuccess: (s) => {
        setNewName('');
        navigate(standardsPath(s.id, from));
      },
    });
  };

  return (
    <div className="flex h-full min-w-[1280px] flex-col">
      <header className="flex h-[52px] shrink-0 items-center gap-4 border-b border-border bg-surface px-4">
        <Logo />
        <span className="h-5 w-px bg-border" aria-hidden />
        <span className="text-sm font-medium">Topic standards</span>
        <span className="flex-1" />
        {backTo && (
          <Link href={screenPath(backTo, 'resources')} className="flex h-8 items-center gap-1.5 rounded px-3 text-sm text-text-2 hover:bg-surface-2 hover:text-text">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
            Back to project
          </Link>
        )}
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="scrollbar-thin flex w-72 shrink-0 flex-col gap-3 overflow-y-auto border-r border-border bg-surface/40 p-4" aria-label="Topics">
          <div>
            <h2 className="text-lg font-semibold">Topics</h2>
            <p className="mt-0.5 text-xs text-text-2">Mỗi chủ đề có thumbnail chuẩn, bộ tiêu chí chấm và mẫu thiết kế riêng. Bấm bút để sửa tên, thùng rác để xoá. Bạn chọn chủ đề cho dự án ở thẻ 3 của bước Resources.</p>
          </div>
          {list.isLoading ? (
            <SkeletonRows rows={4} />
          ) : list.isError ? (
            <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
          ) : list.data && list.data.length === 0 ? (
            <EmptyState text="Chưa có chủ đề nào. Bạn đặt tên chủ đề đầu tiên bên dưới." />
          ) : (
            <ul className="space-y-1">
              {list.data?.map((s) => (
                <li key={s.id}>
                  <TopicRow topic={s} isOpen={s.id === standardId} from={from} />
                </li>
              ))}
            </ul>
          )}
          <form
            className="mt-auto space-y-2 border-t border-border pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <Label htmlFor="new-standard">New topic</Label>
            <Input id="new-standard" value={newName} maxLength={80} placeholder="Car restoration" onChange={(e) => setNewName(e.target.value)} />
            <Button type="submit" size="sm" variant="outline" className="w-full" disabled={!newName.trim() || create.isPending}>
              <Plus className="h-3.5 w-3.5" aria-hidden />
              Add topic
            </Button>
            {create.isError && <p className="text-xs text-danger">{errorMessage(create.error)}</p>}
          </form>
        </aside>
        <main className="scrollbar-thin min-w-0 flex-1 overflow-y-auto p-6">
          {standardId ? (
            <StandardEditor standardId={standardId} from={from} />
          ) : list.data && list.data.length === 0 ? (
            <p className="text-sm text-text-2">Bạn tạo một chủ đề ở cột trái để bắt đầu.</p>
          ) : (
            <Skeleton className="h-40" />
          )}
        </main>
      </div>
    </div>
  );
}
