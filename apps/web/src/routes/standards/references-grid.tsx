import { MAX_REFERENCES_PER_STANDARD, type Standard, type StandardReference } from '@thumbdesk/shared';
import { ImagePlus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { errorMessage, fileUrl } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Banner, EmptyState } from '@/components/ui/feedback';
import { Input, Label } from '@/components/ui/field';
import { useAddReference, useRemoveReference, useUpdateReference, type ReferenceChanges } from '@/data/use-standards';

const ACCEPT = 'image/jpeg,image/png,image/webp';

/** A text field that saves once when it loses focus, and only if the value changed. */
function BlurField({ id, label, value, onSave, placeholder, inputMode, suffix }: { id: string; label: string; value: string; onSave: (v: string) => void; placeholder?: string; inputMode?: 'numeric' | 'decimal'; suffix?: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <div className="min-w-0">
      <Label htmlFor={id} hint={suffix}>
        {label}
      </Label>
      <Input
        id={id}
        className="h-7 px-2 text-xs"
        value={draft}
        placeholder={placeholder}
        inputMode={inputMode}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft.trim() !== value && onSave(draft.trim())}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
    </div>
  );
}

/** "" → null; "1.2M" is not accepted, only digits. Undefined when the text is not a number. */
function parseViews(text: string): number | null | undefined {
  const clean = text.replace(/[\s,.]/g, '');
  if (clean === '') return null;
  return /^\d+$/.test(clean) ? Number(clean) : undefined;
}

/** "9.8" (percent) → 980 basis points; "" → null. */
function parseCtr(text: string): number | null | undefined {
  const clean = text.replace(',', '.').replace('%', '').trim();
  if (clean === '') return null;
  const n = Number(clean);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) : undefined;
}

function ReferenceTile({ r, onSave, onRemove, isBusy }: { r: StandardReference; onSave: (changes: ReferenceChanges) => void; onRemove: () => void; isBusy: boolean }) {
  const [fieldError, setFieldError] = useState<string | null>(null);
  return (
    <li className="min-w-0 rounded border border-border p-2">
      <div className="relative aspect-video overflow-hidden rounded bg-surface-2">
        <img src={fileUrl(r.fileId)} alt={r.label} className="h-full w-full object-cover" loading="lazy" />
        <Button size="icon-sm" variant="ghost" className="absolute right-1 top-1 bg-black/60" onClick={onRemove} disabled={isBusy} aria-label={`Remove ${r.label}`} title="Remove picture">
          <Trash2 className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <div className="col-span-2">
          <BlurField id={`label-${r.id}`} label="Name" value={r.label} onSave={(v) => (v ? onSave({ label: v }) : setFieldError('Tên ảnh không được để trống.'))} />
        </div>
        <div className="col-span-2">
          <BlurField id={`channel-${r.id}`} label="Channel" suffix="optional" value={r.channelTitle ?? ''} onSave={(v) => onSave({ channelTitle: v || null })} />
        </div>
        <BlurField
          id={`views-${r.id}`}
          label="Views"
          suffix="optional"
          inputMode="numeric"
          value={r.viewCount === null ? '' : String(r.viewCount)}
          onSave={(v) => {
            const n = parseViews(v);
            if (n === undefined) return setFieldError('Lượt xem chỉ gồm chữ số, ví dụ 542000.');
            setFieldError(null);
            onSave({ viewCount: n });
          }}
        />
        <BlurField
          id={`ctr-${r.id}`}
          label="CTR"
          suffix="%, optional"
          inputMode="decimal"
          value={r.ctrBp === null ? '' : (r.ctrBp / 100).toString()}
          onSave={(v) => {
            const n = parseCtr(v);
            if (n === undefined) return setFieldError('CTR là phần trăm từ 0 đến 100, ví dụ 9.8.');
            setFieldError(null);
            onSave({ ctrBp: n });
          }}
        />
      </div>
      {fieldError && <p className="mt-1 text-[11px] text-danger">{fieldError}</p>}
    </li>
  );
}

/** Good thumbnails of the topic, uploaded by the user, with the real results they know. */
export function ReferencesGrid({ standard }: { standard: Standard }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const add = useAddReference(standard.id);
  const update = useUpdateReference();
  const remove = useRemoveReference();
  const [uploading, setUploading] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const list = standard.references;
  const room = MAX_REFERENCES_PER_STANDARD - list.length;

  const upload = async (files: FileList | null) => {
    if (!files) return;
    setUploadError(null);
    const picked = Array.from(files).slice(0, Math.max(0, room));
    setUploading(picked.length);
    for (const file of picked) {
      try {
        await add.mutateAsync(file);
      } catch (error) {
        setUploadError(`${file.name}: ${errorMessage(error)}`);
      }
      setUploading((n) => n - 1);
    }
    if (files.length > picked.length) setUploadError(`Mỗi chủ đề tối đa ${MAX_REFERENCES_PER_STANDARD} ảnh. Bỏ qua ${files.length - picked.length} ảnh.`);
    if (inputRef.current) inputRef.current.value = '';
  };

  const pick = (
    <Button size="sm" variant="outline" onClick={() => inputRef.current?.click()} disabled={room <= 0 || uploading > 0}>
      <ImagePlus className="h-3.5 w-3.5" aria-hidden />
      {uploading > 0 ? `Uploading ${uploading}…` : 'Add pictures'}
    </Button>
  );

  return (
    <Card>
      <header className="mb-3 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">
            Reference pictures <span className="num text-sm font-normal text-text-2">{list.length} of {MAX_REFERENCES_PER_STANDARD}</span>
          </h2>
          <p className="mt-0.5 text-xs text-text-2">
            Thumbnail tốt của chủ đề này để đối chiếu. Research agent chấm chúng bằng cùng bộ tiêu chí với thiết kế. Kênh, lượt xem và CTR không bắt buộc; nhập vào thì cột Real result ở bước Evaluate có số liệu.
          </p>
        </div>
        {list.length > 0 && pick}
      </header>
      <input ref={inputRef} type="file" accept={ACCEPT} multiple className="hidden" onChange={(e) => void upload(e.target.files)} />
      {uploadError && (
        <Banner tone="danger" className="mb-3">
          {uploadError}
        </Banner>
      )}
      {(update.isError || remove.isError) && (
        <Banner tone="danger" className="mb-3">
          {errorMessage(update.error ?? remove.error)}
        </Banner>
      )}
      {list.length === 0 && uploading === 0 ? (
        <EmptyState text="Chưa có ảnh tham chiếu. Bạn thêm vài thumbnail tốt của chủ đề này." action={pick} />
      ) : (
        <ul className="grid grid-cols-4 gap-3">
          {list.map((r) => (
            <ReferenceTile
              key={r.id}
              r={r}
              isBusy={remove.isPending}
              onSave={(changes) => update.mutate({ id: r.id, changes })}
              onRemove={() => {
                if (window.confirm(`Bỏ ảnh "${r.label}" khỏi chủ đề này?`)) remove.mutate(r.id);
              }}
            />
          ))}
          {Array.from({ length: uploading }, (_, i) => (
            <li key={`up-${i}`} className="aspect-video animate-pulse rounded bg-surface-2" aria-label="Uploading" />
          ))}
        </ul>
      )}
    </Card>
  );
}
