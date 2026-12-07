import { ACCEPTED_IMAGE_TYPES, CHANNEL_ASSET_KIND_LABELS, CHANNEL_ASSET_KINDS, MAX_CHANNEL_ASSETS, type Channel, type ChannelAsset, type ChannelAssetKind } from '@thumbdesk/shared';
import { Pencil, Trash2, Upload } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, ProgressBar, SkeletonRows } from '@/components/ui/feedback';
import { Input, Label } from '@/components/ui/field';
import { StatusDot, type Tone } from '@/components/ui/status';
import { uploadChannelAsset, useChannelAssetActions, useChannelAssets } from '@/data/use-reuse';
import { errorMessage, fileUrl } from '@/lib/api';
import { formatBytes } from '@/lib/format';

const SELECT = 'h-8 rounded border border-border-strong bg-surface-2 px-2 text-sm';

/** Whether the asset has its cut-out: a person is cut once, the first time it is used, and kept. */
export function cutoutStatus(asset: ChannelAsset): { tone: Tone; label: string } {
  if (asset.kind === 'logo' || asset.kind === 'graphic') return { tone: 'muted', label: 'Kept whole' };
  if (asset.cutoutMethod === 'model' || asset.cutoutMethod === 'user') return { tone: 'success', label: 'Cut out' };
  if (asset.cutoutMethod === 'simulated') return { tone: 'warning', label: 'Cut out (simulated)' };
  return { tone: 'neutral', label: 'Not cut out yet' };
}

function AssetThumb({ asset }: { asset: ChannelAsset }) {
  const [isBroken, setIsBroken] = useState(false);
  if (isBroken) return <span className="flex h-10 w-14 shrink-0 items-center justify-center rounded-sm bg-surface-2 text-center text-[10px] text-danger">Không tải được ảnh</span>;
  return <img src={fileUrl(asset.cutoutFileId ?? asset.fileId)} alt="" loading="lazy" className="h-10 w-14 shrink-0 rounded-sm bg-black object-contain" onError={() => setIsBroken(true)} />;
}

function AssetRow({ asset, channelId }: { asset: ChannelAsset; channelId: string }) {
  const { update, remove } = useChannelAssetActions(channelId);
  const [mode, setMode] = useState<'view' | 'rename' | 'remove'>('view');
  const [name, setName] = useState(asset.name);
  const status = cutoutStatus(asset);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || trimmed === asset.name) return setMode('view');
    update.mutate({ id: asset.id, name: trimmed }, { onSuccess: () => setMode('view') });
  };
  return (
    <li className="flex items-center gap-2 rounded px-1 py-1 hover:bg-surface-2">
      <AssetThumb asset={asset} />
      {mode === 'rename' ? (
        <form onSubmit={submit} className="flex min-w-0 flex-1 items-center gap-1">
          <Input autoFocus aria-label="Asset name" className="h-7 min-w-0 flex-1 px-2" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" size="sm" variant="outline" disabled={!name.trim() || update.isPending}>
            {update.isPending ? 'Saving…' : 'Save name'}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setMode('view')}>
            Cancel
          </Button>
        </form>
      ) : mode === 'remove' ? (
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm">Remove "{asset.name}" from the channel?</p>
          <p className="text-xs text-text-2">Dự án đã dùng ảnh này vẫn giữ ảnh gốc.</p>
          <div className="mt-1 flex gap-1">
            <Button size="sm" variant="outline" className="border-danger/60 text-danger" onClick={() => remove.mutate(asset.id)} disabled={remove.isPending}>
              {remove.isPending ? 'Removing…' : 'Remove asset'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMode('view')}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm" title={asset.originalFileName}>
              {asset.name}
            </p>
            <p className="flex items-center gap-2 text-xs text-text-3">
              {CHANNEL_ASSET_KIND_LABELS[asset.kind]}
              <StatusDot tone={status.tone} label={status.label} className="text-text-3" />
            </p>
          </div>
          <Button size="icon-sm" variant="ghost" aria-label={`Rename ${asset.name}`} title="Rename" onClick={() => setMode('rename')}>
            <Pencil className="h-3.5 w-3.5" aria-hidden />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label={`Remove ${asset.name}`} title="Remove" onClick={() => setMode('remove')}>
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
          </Button>
        </>
      )}
      {(update.isError || remove.isError) && <p className="text-xs text-danger">{errorMessage(update.error ?? remove.error)}</p>}
    </li>
  );
}

/** Adds one picture to the shelf: a file, its kind and a name. */
function AddAssetForm({ channelId, maxBytes, onDone }: { channelId: string; maxBytes: number; onDone: () => void }) {
  const { refresh } = useChannelAssetActions(channelId);
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<ChannelAssetKind>('logo');
  const [name, setName] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pick = (f: File | undefined) => {
    if (!f) return;
    setError(null);
    if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(f.type)) return setError('Không nhận định dạng này. Chỉ nhận JPG, PNG, WebP.');
    if (f.size > maxBytes) return setError(`Ảnh ${formatBytes(f.size)}, vượt giới hạn ${formatBytes(maxBytes)}.`);
    setFile(f);
    if (!name.trim()) setName(f.name.replace(/\.[^.]+$/, '').slice(0, 80));
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!file || !name.trim()) return;
    setError(null);
    setProgress(0);
    uploadChannelAsset(channelId, { kind, name: name.trim(), file }, setProgress)
      .then(async () => {
        await refresh();
        onDone();
      })
      .catch((err: unknown) => setError(errorMessage(err)))
      .finally(() => setProgress(null));
  };
  return (
    <form onSubmit={submit} className="mt-2 space-y-2 rounded border border-dashed border-border-strong p-2">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => input.current?.click()} disabled={progress !== null}>
          <Upload className="h-3.5 w-3.5" aria-hidden />
          {file ? 'Choose another file' : 'Choose a file'}
        </Button>
        <span className="min-w-0 flex-1 truncate text-xs text-text-2">{file ? `${file.name} · ${formatBytes(file.size)}` : 'JPG, PNG hoặc WebP.'}</span>
        <input
          ref={input}
          type="file"
          hidden
          accept={ACCEPTED_IMAGE_TYPES.join(',')}
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      <div className="flex items-end gap-2">
        <div>
          <Label htmlFor="channel-asset-kind">Kind</Label>
          <select id="channel-asset-kind" className={SELECT} value={kind} onChange={(e) => setKind(e.target.value as ChannelAssetKind)}>
            {CHANNEL_ASSET_KINDS.map((k) => (
              <option key={k} value={k}>
                {CHANNEL_ASSET_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0 flex-1">
          <Label htmlFor="channel-asset-name">Name</Label>
          <Input id="channel-asset-name" value={name} maxLength={80} placeholder="Ví dụ: Logo kênh, Anh Minh cười" onChange={(e) => setName(e.target.value)} />
        </div>
      </div>
      <p className="text-xs text-text-3">{kind === 'person' ? 'Ảnh người được cắt nền một lần, lần đầu dùng trong dự án; các lần sau dùng lại phần đã cắt.' : kind === 'prop' ? 'Đồ vật được cắt nền một lần và dùng lại.' : 'Logo và hình đồ hoạ được giữ nguyên, không cắt nền.'}</p>
      {progress !== null && <ProgressBar value={progress} />}
      {error && (
        <p className="text-xs text-danger" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-1">
        <Button type="submit" size="sm" variant="outline" disabled={!file || !name.trim() || progress !== null}>
          {progress !== null ? 'Saving…' : 'Add to the channel'}
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/**
 * The channel's asset shelf (docs/12 #5): logos, the host's photos, stickers and props kept once
 * for every project of the channel. Shown under the channel identity; no screen of its own.
 */
export function ChannelAssetsSection({ channel, maxImageBytes }: { channel: Channel; maxImageBytes: number }) {
  const assets = useChannelAssets(channel.id);
  const [isAdding, setIsAdding] = useState(false);
  const count = assets.data?.length ?? 0;
  const isFull = count >= MAX_CHANNEL_ASSETS;
  return (
    <section className="mt-3 border-t border-border pt-3" aria-label="Channel assets">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium">Channel assets</h3>
          <p className="text-xs text-text-2">Logo, ảnh người dẫn, sticker và đạo cụ của kênh, lưu một lần để dùng ở mọi dự án.</p>
        </div>
        {!isAdding && count > 0 && (
          <Button size="sm" variant="outline" onClick={() => setIsAdding(true)} disabled={isFull} title={isFull ? `Kênh đã có ${MAX_CHANNEL_ASSETS} ảnh. Bạn gỡ bớt để thêm.` : undefined}>
            Add asset
          </Button>
        )}
      </div>
      {assets.isLoading ? (
        <SkeletonRows rows={2} className="mt-2" />
      ) : assets.isError ? (
        <ErrorState message={errorMessage(assets.error)} onRetry={() => void assets.refetch()} className="mt-2" />
      ) : count === 0 && !isAdding ? (
        <EmptyState
          className="mt-2"
          text="Kênh chưa có ảnh dùng chung nào."
          action={
            <Button size="sm" variant="outline" onClick={() => setIsAdding(true)}>
              Add the first asset
            </Button>
          }
        />
      ) : (
        <ul className="mt-2 space-y-0.5">
          {assets.data?.map((a) => (
            <AssetRow key={a.id} asset={a} channelId={channel.id} />
          ))}
        </ul>
      )}
      {isAdding && <AddAssetForm channelId={channel.id} maxBytes={maxImageBytes} onDone={() => setIsAdding(false)} />}
    </section>
  );
}
