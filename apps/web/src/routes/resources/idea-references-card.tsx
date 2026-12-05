import { ACCEPTED_IMAGE_TYPES, ideaReferenceLabel, parseYoutubeVideoId, youtubeWatchUrl, type AgentState, type IdeaReference, type ProjectBundle } from '@thumbdesk/shared';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { errorMessage, fileUrl } from '@/lib/api';
import { cn } from '@/lib/cn';
import { latestRun } from '@/data/use-agent-state';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { Input, Label } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { IdeaPanel, StandardPanel, type ReferenceWork } from './reference-panels';
import { useAddIdeaReference, useRemoveIdeaReference } from './useResources';

function AddReferenceForm({ projectId, onDone }: { projectId: string; onDone: (added?: IdeaReference) => void }) {
  const [link, setLink] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const add = useAddIdeaReference(projectId);
  const fileInput = useRef<HTMLInputElement>(null);
  const hasLink = link.trim().length > 0;
  const isLinkValid = !hasLink || parseYoutubeVideoId(link) !== null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!file && !hasLink) return setError('Bạn dán một link video YouTube hoặc chọn một ảnh thumbnail.');
    if (!file && !isLinkValid) return setError('Link này không phải link video YouTube. Bạn dán link dạng youtube.com/watch?v=… hoặc youtu.be/…');
    setError(null);
    add.mutate(file ? { file, learnNote: note.trim() } : { url: link.trim(), learnNote: note.trim() }, { onSuccess: (added) => onDone(added) });
  };

  return (
    <form onSubmit={submit} className="mt-3 space-y-2 rounded border border-border bg-bg/40 p-3">
      <div>
        <Label htmlFor="reference-link" hint="ThumbDesk tự lấy thumbnail của video">
          YouTube link
        </Label>
        <Input
          id="reference-link"
          value={link}
          maxLength={500}
          placeholder="https://www.youtube.com/watch?v=…"
          disabled={Boolean(file) || add.isPending}
          aria-invalid={!isLinkValid}
          onChange={(e) => setLink(e.target.value)}
        />
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs text-text-3">hoặc</span>
        <Button size="sm" variant="outline" onClick={() => fileInput.current?.click()} disabled={add.isPending}>
          {file ? 'Change image' : 'Upload thumbnail'}
        </Button>
        <span className="min-w-0 flex-1 truncate text-xs text-text-2">{file?.name ?? 'Chưa chọn ảnh'}</span>
        {file && (
          <Button size="sm" variant="ghost" onClick={() => setFile(null)} disabled={add.isPending}>
            Clear
          </Button>
        )}
        <input ref={fileInput} type="file" hidden accept={ACCEPTED_IMAGE_TYPES.join(',')} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </div>
      <div>
        <Label htmlFor="learn-note" hint="không bắt buộc">
          What to learn
        </Label>
        <Input id="learn-note" value={note} maxLength={200} placeholder="Ví dụ: chữ to một bên, mặt người nhìn về phía chữ" disabled={add.isPending} onChange={(e) => setNote(e.target.value)} />
      </div>
      {(error || add.isError) && <p className="text-xs text-danger">{error ?? errorMessage(add.error)}</p>}
      <div className="flex gap-2">
        <Button size="sm" variant="outline" type="submit" disabled={add.isPending || (!file && !hasLink)}>
          {add.isPending ? (file ? 'Saving…' : 'Getting thumbnail…') : 'Add reference'}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onDone()} disabled={add.isPending}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** An agent's work on one reference, from the project's agent state. */
function workOn(state: AgentState | undefined, agentId: 'idea' | 'research', referenceId: string): ReferenceWork {
  const run = latestRun(state, agentId);
  const isAbout = run?.ideaReferenceId === referenceId;
  return { isRunning: isAbout && state?.runningAgentId === agentId, failed: isAbout && run?.status === 'failed' ? run : null };
}

export function IdeaReferencesCard({
  bundle,
  state,
  disabled,
  onReadIdea,
  onScoreStandard,
}: {
  bundle: ProjectBundle;
  state: AgentState | undefined;
  disabled: boolean;
  onReadIdea: (ideaReferenceId: string) => void;
  onScoreStandard: (ideaReferenceId: string) => void;
}) {
  const [isAdding, setIsAdding] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // The reference that waits for the remove confirmation.
  const [removingId, setRemovingId] = useState<string | null>(null);
  const remove = useRemoveIdeaReference(bundle.project.id);
  const refs = bundle.ideaReferences;
  const selected = refs.find((r) => r.id === selectedId) ?? refs[0] ?? null;
  const scoreOf = (id: string) => bundle.benchmarks.find((b) => b.ideaReferenceId === id) ?? null;

  // A removed reference cannot stay selected.
  useEffect(() => {
    if (selectedId && !refs.some((r) => r.id === selectedId)) setSelectedId(null);
  }, [refs, selectedId]);

  const addButton = (
    <Button size="sm" variant="outline" onClick={() => setIsAdding(true)} disabled={disabled}>
      <Plus className="h-3.5 w-3.5" aria-hidden />
      Add reference
    </Button>
  );

  return (
    <>
      <Card>
        <CardHeader
          step={4}
          title="Idea references"
          hint="Thumbnail mẫu để AI học ý tưởng. Dán link video YouTube hoặc tải ảnh thumbnail lên; AI học ý tưởng, không sao chép hình ảnh của mẫu."
          action={!isAdding && refs.length > 0 && addButton}
        />
        {refs.length === 0 && !isAdding ? (
          <EmptyState text="Chưa có mẫu nào. Mẫu không bắt buộc; thêm khi bạn muốn AI học ý tưởng và lấy mốc chấm điểm từ một thumbnail cụ thể." action={addButton} />
        ) : (
          <ul className="space-y-1.5">
            {refs.map((r) => {
              const score = scoreOf(r.id);
              const label = ideaReferenceLabel(r);
              const isSelected = selected?.id === r.id;
              return (
                <li key={r.id} className={cn('flex items-center gap-2 rounded border p-1.5', isSelected ? 'border-accent/60 bg-accent-soft' : 'border-border')}>
                  <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-pressed={isSelected} onClick={() => setSelectedId(r.id)}>
                    <img src={fileUrl(r.fileId)} alt="" className="aspect-video w-24 shrink-0 rounded bg-surface-2 object-cover" loading="lazy" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm" title={label}>
                        {label}
                      </span>
                      <span className="block truncate text-xs text-text-3">{r.youtubeVideoId ? (r.channelTitle ?? 'YouTube') : 'Uploaded picture'}</span>
                      <span className="mt-0.5 flex flex-wrap gap-x-3">
                        <StatusDot tone={r.idea ? (r.idea.isSimulated ? 'warning' : 'success') : 'muted'} label={r.idea ? (r.idea.isSimulated ? 'Idea simulated' : 'Idea read') : 'Idea not read'} className="text-[11px] text-text-2" />
                        <StatusDot
                          tone={score ? (score.isSimulated ? 'warning' : 'success') : 'muted'}
                          label={score ? `Standard ${score.scoreTotal ?? '—'}/100${score.isSimulated ? ' · simulated' : ''}` : 'Standard not scored'}
                          className="text-[11px] text-text-2"
                        />
                      </span>
                      {removingId === r.id && <span className="mt-0.5 block text-xs text-text-2">Gỡ mẫu này khỏi dự án. AI sẽ không đọc mẫu này nữa.</span>}
                    </span>
                  </button>
                  {removingId === r.id ? (
                    <div className="flex shrink-0 gap-1">
                      <Button size="sm" variant="outline" className="border-danger/60 text-danger hover:bg-danger/10" onClick={() => remove.mutate(r.id, { onSettled: () => setRemovingId(null) })} disabled={remove.isPending}>
                        {remove.isPending ? 'Removing…' : 'Remove reference'}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setRemovingId(null)} disabled={remove.isPending}>
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      className="shrink-0 hover:text-danger"
                      aria-label={`Remove reference: ${label}`}
                      title="Remove"
                      onClick={() => {
                        remove.reset();
                        setRemovingId(r.id);
                      }}
                      disabled={disabled || remove.isPending}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {remove.isError && <p className="mt-2 text-xs text-danger">{errorMessage(remove.error)} Bạn thử gỡ lại.</p>}
        {isAdding && (
          <AddReferenceForm
            projectId={bundle.project.id}
            onDone={(added) => {
              setIsAdding(false);
              if (added) setSelectedId(added.id);
            }}
          />
        )}
      </Card>
      {selected && (
        <Card className="col-span-2" aria-label="Selected idea reference">
          <header className="mb-3 flex items-start gap-3">
            <img src={fileUrl(selected.fileId)} alt="" className="aspect-video w-40 shrink-0 rounded bg-surface-2 object-cover" />
            <div className="min-w-0 flex-1">
              <p className="text-xs text-text-3">Idea reference</p>
              <h2 className="truncate text-lg font-semibold" title={ideaReferenceLabel(selected)}>
                {ideaReferenceLabel(selected)}
              </h2>
              <p className="mt-0.5 text-xs text-text-2">
                {selected.youtubeVideoId ? (selected.channelTitle ?? 'YouTube') : 'Uploaded picture'}
                {selected.learnNote.trim() && selected.title ? ` · Learn: ${selected.learnNote}` : ''}
              </p>
              <p className="mt-1 text-xs text-text-2">Hai bảng dưới do agent AI lập từ mẫu này: ý tưởng để đội AI học, và điểm theo các tiêu chí của dự án để làm mốc chấm thiết kế của bạn.</p>
            </div>
            {selected.youtubeVideoId && (
              <a
                href={youtubeWatchUrl(selected.youtubeVideoId)}
                target="_blank"
                rel="noreferrer"
                className="flex h-7 shrink-0 items-center gap-1.5 rounded px-2.5 text-xs text-text-2 hover:bg-surface-2 hover:text-text"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                Open on YouTube
              </a>
            )}
          </header>
          <div className="grid grid-cols-2 gap-3">
            <IdeaPanel reference={selected} work={workOn(state, 'idea', selected.id)} canRun={!disabled} onRead={() => onReadIdea(selected.id)} />
            <StandardPanel score={scoreOf(selected.id)} standard={bundle.standard} work={workOn(state, 'research', selected.id)} canRun={!disabled} onScore={() => onScoreStandard(selected.id)} />
          </div>
        </Card>
      )}
    </>
  );
}
