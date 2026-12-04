import type { Standard } from '@thumbdesk/shared';
import { ArrowLeft, Plus } from 'lucide-react';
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
import { CriteriaEditor } from './criteria-editor';
import { ReferencesGrid } from './references-grid';
import { useCreateStandard, useRemoveStandard, useStandard, useStandardList, useUpdateStandard } from '@/data/use-standards';

function NameAndDescription({ standard }: { standard: Standard }) {
  const update = useUpdateStandard(standard.id);
  const [name, setName] = useState(standard.name);
  const [description, setDescription] = useState(standard.description);
  useEffect(() => setName(standard.name), [standard.name]);
  useEffect(() => setDescription(standard.description), [standard.description]);
  return (
    <Card>
      <div className="grid grid-cols-[1fr_2fr] gap-4">
        <div>
          <Label htmlFor="standard-name">Topic</Label>
          <Input
            id="standard-name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => (name.trim() && name.trim() !== standard.name ? update.mutate({ name: name.trim() }) : setName(standard.name))}
          />
        </div>
        <div>
          <Label htmlFor="standard-description" hint="optional">
            What the topic covers
          </Label>
          <Textarea
            id="standard-description"
            className="min-h-8 text-sm"
            rows={2}
            maxLength={1000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onBlur={() => description.trim() !== standard.description && update.mutate({ description: description.trim() })}
          />
        </div>
      </div>
      {update.isError && <p className="mt-2 text-xs text-danger">{errorMessage(update.error)}</p>}
    </Card>
  );
}

function StandardEditor({ standardId, from }: { standardId: string; from: string | null }) {
  const standard = useStandard(standardId);
  const remove = useRemoveStandard();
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
        <div>
          <h1 className="text-xl font-semibold">{s.name}</h1>
          <p className="mt-1 text-xs text-text-2">
            Version <span className="num">{s.version}</span> · <span className="num">{s.references.length}</span> reference pictures · updated {formatDateTime(s.updatedAt)}
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          disabled={remove.isPending}
          onClick={() => {
            if (!window.confirm(`Bỏ chủ đề "${s.name}" khỏi danh sách? Dự án đã chọn chủ đề này vẫn giữ điểm cũ.`)) return;
            remove.mutate(s.id, { onSuccess: () => navigate(standardsPath(null, from), { replace: true }) });
          }}
        >
          Remove topic
        </Button>
      </div>
      {s.isDeleted && <p className="text-xs text-warning">Chủ đề này đã bị bỏ khỏi danh sách. Dự án không chọn được nữa.</p>}
      <NameAndDescription standard={s} />
      <CriteriaEditor key={`${s.id}-${s.version}`} standard={s} />
      <ReferencesGrid standard={s} />
    </div>
  );
}

/** Topic standards: per topic, the 8 criteria's points and guidance, and reference pictures. */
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
            <p className="mt-0.5 text-xs text-text-2">Mỗi chủ đề có bộ tiêu chí chấm và ảnh tham chiếu riêng. Bạn chọn chủ đề cho dự án ở thẻ 3 của bước Resources.</p>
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
                  <Link
                    href={standardsPath(s.id, from)}
                    aria-current={s.id === standardId ? 'page' : undefined}
                    className={cn('block rounded px-2 py-1.5 text-sm', s.id === standardId ? 'bg-accent-soft text-accent' : 'hover:bg-surface-2')}
                  >
                    <span className="block truncate">{s.name}</span>
                    <span className="num block text-[11px] text-text-2">
                      v{s.version} · {s.referenceCount} pictures
                    </span>
                  </Link>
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
