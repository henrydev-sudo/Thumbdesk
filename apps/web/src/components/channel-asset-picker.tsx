import { CHANNEL_ASSET_KIND_LABELS, CHANNEL_ASSET_ZONE, LAYER_KIND_LABELS, type ChannelAsset, type ProjectBundle, type SourceImage } from '@thumbdesk/shared';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { EmptyState, ErrorState, SkeletonRows } from '@/components/ui/feedback';
import { useAttachChannelAsset, useChannelAssets } from '@/data/use-reuse';
import { errorMessage, fileUrl } from '@/lib/api';
import { cn } from '@/lib/cn';

function AssetButton({ asset, isInProject, isDisabled, isBusy, onPick }: { asset: ChannelAsset; isInProject: boolean; isDisabled: boolean; isBusy: boolean; onPick: () => void }) {
  const [isBroken, setIsBroken] = useState(false);
  return (
    <button
      type="button"
      disabled={isDisabled}
      onClick={onPick}
      title={`${asset.name} · ${CHANNEL_ASSET_KIND_LABELS[asset.kind]} · vào vùng ${LAYER_KIND_LABELS[CHANNEL_ASSET_ZONE[asset.kind]]}`}
      aria-label={`Use ${asset.name} from this channel`}
      className={cn('group relative w-[84px] rounded border border-border-strong p-0.5 text-left hover:border-accent disabled:cursor-not-allowed disabled:opacity-50', isBusy && 'animate-pulse')}
    >
      {isBroken ? (
        <span className="flex h-[52px] w-full items-center justify-center rounded-sm bg-surface-2 px-1 text-center text-[10px] text-danger">Không tải được ảnh</span>
      ) : (
        <img src={fileUrl(asset.cutoutFileId ?? asset.fileId)} alt="" loading="lazy" className="h-[52px] w-full rounded-sm bg-black object-contain" onError={() => setIsBroken(true)} />
      )}
      <span className="mt-0.5 block truncate px-0.5 text-[11px] text-text-2 group-hover:text-text">{asset.name}</span>
      {isInProject && (
        <span className="absolute right-1 top-1 rounded-sm bg-black/70 p-0.5" title="Đã có trong dự án">
          <Check className="h-3 w-3 text-success" aria-hidden />
          <span className="sr-only">Already in this project</span>
        </span>
      )}
    </button>
  );
}

/**
 * "From this channel" (docs/12 #5): the channel's shelf as a picker. Picking an asset puts it in
 * the project as a source image that points at the same stored file (no new upload), recorded
 * in the history as "from channel assets". Used on Resources and in Design's Add image panel.
 */
export function ChannelAssetPicker({ bundle, isDisabled, onAttached }: { bundle: ProjectBundle; isDisabled: boolean; onAttached?: (source: SourceImage) => void }) {
  const assets = useChannelAssets(bundle.channel.id);
  const attach = useAttachChannelAsset(bundle.project.id);
  const [busyId, setBusyId] = useState<string | null>(null);
  const inProject = new Set(bundle.sourceImages.map((s) => s.fileId));
  if (assets.isLoading) return <SkeletonRows rows={1} />;
  if (assets.isError) return <ErrorState message={errorMessage(assets.error)} onRetry={() => void assets.refetch()} />;
  if (!assets.data || assets.data.length === 0) return <EmptyState text={`Kênh ${bundle.channel.name} chưa có ảnh dùng chung. Bạn thêm ở mục Channel assets của bước Resources.`} />;
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {assets.data.map((a) => (
          <AssetButton
            key={a.id}
            asset={a}
            isInProject={inProject.has(a.fileId)}
            isBusy={busyId === a.id}
            isDisabled={isDisabled || attach.isPending}
            onPick={() => {
              setBusyId(a.id);
              attach.mutate({ assetId: a.id }, { onSuccess: (source) => onAttached?.(source), onSettled: () => setBusyId(null) });
            }}
          />
        ))}
      </div>
      {attach.isError && (
        <p className="mt-1 text-xs text-danger" role="alert">
          {errorMessage(attach.error)}
        </p>
      )}
    </div>
  );
}
