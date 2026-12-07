import {
  EXPRESSION_LABELS,
  EXPRESSION_PRESETS,
  expandPadding,
  isPersonPhoto,
  MAX_EDIT_REQUEST,
  PHOTO_EDIT_LABELS,
  type AgentState,
  type ExpressionPreset,
  type ImageLayer,
  type Layer,
  type PhotoEdit,
  type SourceImage,
} from '@thumbdesk/shared';
import { Expand, Eraser, ScanFace, Sparkles, Sun } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Banner } from '@/components/ui/feedback';
import { usePriceSuffix } from '@/components/use-credits';
import { useRunAgent } from '@/data/use-agent-state';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { LayerMenuItem } from './layer-menu';

/** Sharpen doubles the picture; the API takes pictures up to this size (docs/12 #1). */
const MAX_SHARPEN_SIDE = 2048;

type Size = { width: number; height: number };

/**
 * AI photo edits of the Image agent (docs/12 #1 and #11): Expand, Remove (from a Lasso or Pen
 * outline), Sharpen and the face edits. Each starts an Image agent run; its proposal shows in
 * the AI team panel to keep or discard. Shared by Properties, the layer menu and the Lasso bar.
 */
export function usePhotoEdits({
  projectId,
  optionId,
  state,
  isBusy,
  hasPending,
  hasUnsavedEdits,
  onStarted,
}: {
  projectId: string;
  optionId: string | undefined;
  state: AgentState | undefined;
  /** An agent or team is working. */
  isBusy: boolean;
  /** A proposal waits for Keep or Discard. */
  hasPending: boolean;
  hasUnsavedEdits: boolean;
  /** Opens the AI team panel, where the progress and the proposal show. */
  onStarted: () => void;
}) {
  const runAgent = useRunAgent(projectId);
  const photoPrice = usePriceSuffix(['photo_edit']);
  const facePrice = usePriceSuffix(['face_edit']);
  const availability = state?.photoEdits;
  const blockReason = !availability
    ? 'Đang tải trạng thái AI team.'
    : !availability.isAvailable
      ? (availability.reason ?? 'Chưa sửa ảnh bằng AI được.')
      : isBusy || runAgent.isPending
        ? 'AI team đang làm việc, bạn chờ một chút.'
        : hasPending
          ? 'Giữ hoặc bỏ đề xuất trước.'
          : hasUnsavedEdits
            ? 'Đang lưu thao tác của bạn.'
            : null;

  const start = (edit: PhotoEdit, onDone?: () => void) => {
    if (!optionId || blockReason) return;
    runAgent.mutate(
      { agentId: 'image', optionId, input: { edit } },
      {
        onSuccess: () => {
          onDone?.();
          onStarted();
        },
      },
    );
  };

  return {
    start,
    blockReason,
    isSimulated: Boolean(availability?.isAvailable && availability.isSimulated),
    error: runAgent.error,
    photoPrice,
    facePrice,
  };
}

export type PhotoEdits = ReturnType<typeof usePhotoEdits>;

/** Why an edit cannot run on this layer, for the button's tooltip; null when it can. */
function layerProblem(layer: ImageLayer): string | null {
  if (layer.isLocked) return 'Layer đang khoá. Bạn mở khoá ở cột Layers rồi làm lại.';
  if (!layer.isVisible) return 'Layer đang ẩn. Bạn bật con mắt ở cột Layers rồi làm lại.';
  return null;
}

/**
 * Expand makes sense only for a whole picture that leaves part of the 16:9 frame empty: not a
 * cut-out, nor an AI edit of a cut-out photo (its see-through part is in the picture itself).
 */
function canExpand(layer: ImageLayer, size: Size | null, sourceImages: readonly SourceImage[]): boolean {
  const source = sourceImages.find((s) => s.id === layer.provenance.sourceImageId);
  const isCutOut = Boolean(layer.maskFileId || (source?.maskFileId && layer.provenance.origin === 'agent'));
  return Boolean(size && !isCutOut && expandPadding(layer.transform, size));
}

/** The AI edits of a photo layer in its right-click menu. "Edit face…" opens the form in Properties. */
export function photoEditMenuItems(layer: Layer, size: Size | null, edits: PhotoEdits, sourceImages: readonly SourceImage[], onEditFace: (layerId: string) => void): LayerMenuItem[] {
  if (layer.kind !== 'image') return [];
  const isBlocked = Boolean(edits.blockReason || layerProblem(layer));
  const items: LayerMenuItem[] = [{ kind: 'separator' }];
  if (canExpand(layer, size, sourceImages)) {
    items.push({ kind: 'item', label: `${PHOTO_EDIT_LABELS.expand}${edits.photoPrice}`, icon: <Expand className="h-3.5 w-3.5" />, isDisabled: isBlocked, onSelect: () => edits.start({ kind: 'expand', layerId: layer.id }) });
  }
  items.push({
    kind: 'item',
    label: `${PHOTO_EDIT_LABELS.sharpen}${edits.photoPrice}`,
    icon: <Sparkles className="h-3.5 w-3.5" />,
    isDisabled: isBlocked || (size ? Math.max(size.width, size.height) > MAX_SHARPEN_SIDE : true),
    onSelect: () => edits.start({ kind: 'sharpen', layerId: layer.id }),
  });
  if (isPersonPhoto(layer, sourceImages)) {
    items.push({ kind: 'item', label: 'Edit face…', icon: <ScanFace className="h-3.5 w-3.5" />, isDisabled: isBlocked, onSelect: () => onEditFace(layer.id) });
  }
  return items;
}

/** "Remove with AI" in the Lasso and Pen bar: the outline becomes the mask of the selected photo. */
export function RemoveWithAiButton({ layer, outline, edits, onStarted }: { layer: Layer | undefined; outline: number[] | null; edits: PhotoEdits; onStarted: () => void }) {
  const isPhoto = layer?.kind === 'image';
  const reason = !isPhoto ? 'Bạn chọn một layer ảnh rồi khoanh vật cần xoá.' : (edits.blockReason ?? layerProblem(layer));
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={!outline || Boolean(reason)}
      title={reason ?? 'AI vẽ lại vùng bạn khoanh trên ảnh đang chọn để xoá vật ở đó. Ảnh gốc giữ nguyên; bạn giữ hoặc bỏ kết quả.'}
      onClick={() => outline && isPhoto && edits.start({ kind: 'remove', layerId: layer.id, area: outline }, onStarted)}
    >
      <Eraser className="h-3.5 w-3.5" aria-hidden />
      {PHOTO_EDIT_LABELS.remove}
      {edits.photoPrice}
    </Button>
  );
}

/** The AI edits in Properties of a selected photo layer. */
export function AiEditActions({
  layer,
  size,
  edits,
  sourceImages,
  isFaceFormOpen,
  onFaceForm,
}: {
  layer: ImageLayer;
  size: Size | null;
  edits: PhotoEdits;
  /** The project's photos: their slot says which layer is a person (only those get "Edit face"). */
  sourceImages: readonly SourceImage[];
  isFaceFormOpen: boolean;
  onFaceForm: (isOpen: boolean) => void;
}) {
  const [expression, setExpression] = useState<ExpressionPreset | null>(null);
  const [request, setRequest] = useState('');
  const reason = edits.blockReason ?? layerProblem(layer);
  const isBlocked = Boolean(reason);
  const isFaceAllowed = isPersonPhoto(layer, sourceImages);
  const isTooBig = size ? Math.max(size.width, size.height) > MAX_SHARPEN_SIDE : true;
  const changeExpression = (e: FormEvent) => {
    e.preventDefault();
    const text = request.trim();
    if (!expression && !text) return;
    edits.start({ kind: 'expression', layerId: layer.id, ...(expression ? { expression } : {}), ...(text ? { request: text } : {}) }, () => {
      setExpression(null);
      setRequest('');
    });
  };

  return (
    <div className="space-y-1.5" aria-label="AI edits">
      <h3 className="text-xs font-semibold text-text-2">AI edits</h3>
      <div className="flex flex-wrap gap-1.5">
        {canExpand(layer, size, sourceImages) && (
          <Button size="sm" variant="outline" disabled={isBlocked} title={reason ?? 'AI vẽ thêm phần còn thiếu để ảnh phủ kín khung 16:9.'} onClick={() => edits.start({ kind: 'expand', layerId: layer.id })}>
            <Expand className="h-3.5 w-3.5" aria-hidden />
            {PHOTO_EDIT_LABELS.expand}
            {edits.photoPrice}
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={isBlocked || isTooBig}
          title={reason ?? (isTooBig ? `Ảnh đã lớn. Làm nét bằng AI dùng cho ảnh nhỏ hơn ${MAX_SHARPEN_SIDE} px.` : 'AI phóng ảnh lên 2 lần cho nét hơn, hợp với khung hình cắt từ video.')}
          onClick={() => edits.start({ kind: 'sharpen', layerId: layer.id })}
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          {PHOTO_EDIT_LABELS.sharpen}
          {edits.photoPrice}
        </Button>
        {isFaceAllowed && (
          <Button size="sm" variant="ghost" aria-expanded={isFaceFormOpen} onClick={() => onFaceForm(!isFaceFormOpen)}>
            <ScanFace className="h-3.5 w-3.5" aria-hidden />
            Edit face
          </Button>
        )}
      </div>
      <p className="text-[11px] text-text-3">Muốn xoá một vật: chọn Lasso hoặc Pen, khoanh quanh vật rồi bấm Remove with AI.</p>
      {isFaceAllowed && isFaceFormOpen && (
        <form onSubmit={changeExpression} className="space-y-2 rounded border border-border bg-bg/40 p-2" aria-label="Edit face">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Expression">
            {EXPRESSION_PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={expression === p}
                className={cn('h-7 rounded border px-2 text-xs', expression === p ? 'border-accent text-text' : 'border-border text-text-2 hover:text-text')}
                onClick={() => setExpression((now) => (now === p ? null : p))}
              >
                {EXPRESSION_LABELS[p]}
              </button>
            ))}
          </div>
          <label htmlFor="face-request" className="sr-only">
            Describe the expression
          </label>
          <input
            id="face-request"
            value={request}
            maxLength={MAX_EDIT_REQUEST}
            onChange={(e) => setRequest(e.target.value)}
            placeholder="Or describe it, e.g. shocked, hand over mouth"
            className="h-7 w-full rounded border border-border-strong bg-surface-2 px-2 text-xs placeholder:text-text-3"
          />
          <div className="flex flex-wrap gap-1.5">
            <Button type="submit" size="sm" variant="outline" disabled={isBlocked || (!expression && request.trim() === '')} title={reason ?? undefined}>
              <ScanFace className="h-3.5 w-3.5" aria-hidden />
              {PHOTO_EDIT_LABELS.expression}
              {edits.facePrice}
            </Button>
            <Button size="sm" variant="outline" disabled={isBlocked} title={reason ?? 'AI chỉnh ánh sáng trên người cho khớp với nền phía sau.'} onClick={() => edits.start({ kind: 'relight', layerId: layer.id })}>
              <Sun className="h-3.5 w-3.5" aria-hidden />
              {PHOTO_EDIT_LABELS.relight}
              {edits.facePrice}
            </Button>
          </div>
          <p className="text-[11px] text-text-3">Mô tả nên viết bằng tiếng Anh. Khuôn mặt bị AI sửa sẽ được ghi rõ trong tuyên bố sở hữu khi xuất file.</p>
        </form>
      )}
      {reason && <p className="text-[11px] text-text-3">{reason}</p>}
      {edits.isSimulated && !reason && <p className="text-[11px] text-text-3">Image agent đang chạy giả lập: kết quả là ảnh mẫu có chữ Simulated.</p>}
      {edits.error && <Banner tone="danger">{errorMessage(edits.error)}</Banner>}
    </div>
  );
}
