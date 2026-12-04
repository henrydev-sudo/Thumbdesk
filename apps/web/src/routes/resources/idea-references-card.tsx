import { ACCEPTED_IMAGE_TYPES, type ProjectBundle } from '@thumbdesk/shared';
import { Plus } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { errorMessage, fileUrl } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { Input, Label } from '@/components/ui/field';
import { useAddIdeaReference } from './useResources';

function AddReferenceForm({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const add = useAddIdeaReference(projectId);
  const fileInput = useRef<HTMLInputElement>(null);
  const isNoteValid = note.trim().length >= 3;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!file) return setError('Bạn chọn một ảnh mẫu.');
    if (!isNoteValid) return setError('Ghi rõ học điều gì từ mẫu này (bố cục, kiểu chữ, màu).');
    setError(null);
    add.mutate({ file, learnNote: note.trim() }, { onSuccess: onDone });
  };

  return (
    <form onSubmit={submit} className="mt-3 space-y-2 rounded border border-border bg-bg/40 p-3">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => fileInput.current?.click()}>
          {file ? 'Change image' : 'Choose image'}
        </Button>
        <span className="truncate text-xs text-text-2">{file?.name ?? 'Chưa chọn ảnh'}</span>
        <input ref={fileInput} type="file" hidden accept={ACCEPTED_IMAGE_TYPES.join(',')} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </div>
      <div>
        <Label htmlFor="learn-note" hint="bắt buộc">
          What to learn
        </Label>
        <Input id="learn-note" value={note} maxLength={200} placeholder="Ví dụ: chữ to một bên, mặt người nhìn về phía chữ" onChange={(e) => setNote(e.target.value)} aria-invalid={!isNoteValid && note.length > 0} />
      </div>
      {(error || add.isError) && <p className="text-xs text-danger">{error ?? errorMessage(add.error)}</p>}
      <div className="flex gap-2">
        <Button size="sm" variant="outline" type="submit" disabled={add.isPending || !file || !isNoteValid}>
          {add.isPending ? 'Saving…' : 'Save reference'}
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function IdeaReferencesCard({ bundle, disabled }: { bundle: ProjectBundle; disabled: boolean }) {
  const [isAdding, setIsAdding] = useState(false);
  const refs = bundle.ideaReferences;
  return (
    <Card>
      <CardHeader
        step={4}
        title="Idea references"
        hint="Thumbnail mẫu để AI học ý tưởng. Ghi rõ học điều gì; AI không sao chép hình ảnh của mẫu."
        action={
          !isAdding && (
            <Button size="sm" variant="outline" onClick={() => setIsAdding(true)} disabled={disabled}>
              <Plus className="h-3.5 w-3.5" aria-hidden />
              Add reference
            </Button>
          )
        }
      />
      {refs.length === 0 && !isAdding ? (
        <EmptyState
          text="Chưa có mẫu nào. Mẫu không bắt buộc; thêm nếu bạn muốn AI học một ý cụ thể."
          action={
            <Button size="sm" variant="outline" onClick={() => setIsAdding(true)} disabled={disabled}>
              Add reference
            </Button>
          }
        />
      ) : (
        <ul className="space-y-2">
          {refs.map((r) => (
            <li key={r.id} className="flex items-center gap-3">
              <img src={fileUrl(r.fileId)} alt="" className="aspect-video w-24 shrink-0 rounded bg-surface-2 object-cover" loading="lazy" />
              <div className="min-w-0">
                <p className="text-xs text-text-3">Learn</p>
                <p className="text-sm">{r.learnNote}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {isAdding && <AddReferenceForm projectId={bundle.project.id} onDone={() => setIsAdding(false)} />}
    </Card>
  );
}
