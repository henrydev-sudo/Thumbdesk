import { LAYER_KIND_LABELS, LAYER_KINDS, type LayerKind, type SourceImage } from '@thumbdesk/shared';
import { Link2, Loader2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { errorMessage } from '@/lib/api';
import { useAddImageFromLink } from '@/data/use-source-images';
import { Button } from './ui/button';
import { Input } from './ui/field';

/**
 * One https link to a picture (NextEp, a CDN, an image shared on the web). The server
 * downloads it and keeps it as an original, like an upload. `kind` fixed hides the zone choice.
 */
export function LinkImport({
  projectId,
  isDisabled,
  kind: fixedKind,
  defaultKind = 'character',
  onAdded,
  idPrefix,
}: {
  projectId: string;
  isDisabled: boolean;
  kind?: LayerKind;
  defaultKind?: LayerKind;
  onAdded?: (image: SourceImage) => void;
  idPrefix: string;
}) {
  const [url, setUrl] = useState('');
  const [chosenKind, setChosenKind] = useState<LayerKind>(defaultKind);
  const add = useAddImageFromLink(projectId);
  const kind = fixedKind ?? chosenKind;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!url.trim() || add.isPending) return;
    add.mutate(
      { url: url.trim(), layerKind: kind },
      {
        onSuccess: (image) => {
          setUrl('');
          onAdded?.(image);
        },
      },
    );
  };

  return (
    <form onSubmit={submit} aria-label="Add from a link">
      <label htmlFor={`${idPrefix}-link`} className="mb-1 block text-[11px] font-medium text-text-3">
        From a link
      </label>
      <div className="flex gap-1.5">
        <Input
          id={`${idPrefix}-link`}
          type="url"
          inputMode="url"
          placeholder="https://…/image.png"
          className="h-7 min-w-0 flex-1 px-2 text-xs"
          value={url}
          disabled={isDisabled || add.isPending}
          onChange={(e) => {
            setUrl(e.target.value);
            if (add.isError) add.reset();
          }}
        />
        {!fixedKind && (
          <select
            aria-label="Zone for the picture"
            className="h-7 rounded border border-border-strong bg-surface-2 px-1.5 text-xs"
            value={kind}
            disabled={isDisabled || add.isPending}
            onChange={(e) => setChosenKind(e.target.value as LayerKind)}
          >
            {LAYER_KINDS.map((k) => (
              <option key={k} value={k}>
                {LAYER_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        )}
        <Button type="submit" size="sm" variant="outline" disabled={isDisabled || add.isPending || !url.trim()}>
          {add.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Link2 className="h-3.5 w-3.5" aria-hidden />}
          {add.isPending ? 'Adding' : 'Add'}
        </Button>
      </div>
      {add.isError ? (
        <p className="mt-1 text-[11px] text-danger" role="alert">
          {errorMessage(add.error)}
        </p>
      ) : (
        <p className="mt-1 text-[11px] text-text-3">Dán link ảnh https, ví dụ ảnh NextEp. Ảnh được tải về và giữ nguyên làm ảnh gốc.</p>
      )}
    </form>
  );
}
