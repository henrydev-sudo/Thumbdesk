import { alignEachShift, alignGroupShift, alignToCanvas, distributeShift, applyPatch, fitToCanvas, flipHorizontally, scaleAboutCentre, uuidv7, type AlignEdge, type DesignDocument, type DocumentPatch, type Layer, type LocalSize } from '@thumbdesk/shared';
import { useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceBetween,
  AlignVerticalSpaceBetween,
  ClipboardPaste,
  FolderPlus,
  Paintbrush,
  AlignStartHorizontal,
  AlignStartVertical,
  BringToFront,
  Copy,
  Expand,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  FlipHorizontal2,
  Minimize2,
  SendToBack,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { NumberField } from './property-fields';

const ALIGN: Array<{ edge: AlignEdge; label: string; summary: string; icon: LucideIcon }> = [
  { edge: 'left', label: 'Align left', summary: 'to the left edge', icon: AlignStartVertical },
  { edge: 'center', label: 'Center horizontally', summary: 'to the horizontal centre', icon: AlignCenterVertical },
  { edge: 'right', label: 'Align right', summary: 'to the right edge', icon: AlignEndVertical },
  { edge: 'top', label: 'Align top', summary: 'to the top edge', icon: AlignStartHorizontal },
  { edge: 'middle', label: 'Center vertically', summary: 'to the vertical centre', icon: AlignCenterHorizontal },
  { edge: 'bottom', label: 'Align bottom', summary: 'to the bottom edge', icon: AlignEndHorizontal },
];

/**
 * Every layer but a group can be copied. The patch names the layer each copy is made from
 * (`copyOf`); the server checks the copy is that layer again and keeps its record of who
 * made it, so a copy of an agent's layer is still an agent's layer (CLAUDE.md trust rule 3).
 */
export function canDuplicate(layer: Layer): boolean {
  return layer.kind !== 'group';
}

/** One patch that copies the layers, each copy just above the layer it copies and a little down and to the right. */
export function duplicatePatch(doc: DesignDocument, layers: Layer[]): { patch: DocumentPatch; ids: string[] } {
  const patch: DocumentPatch = [];
  const ids: string[] = [];
  let working = doc;
  for (const layer of layers) {
    const id = uuidv7();
    // An area adjustment has no place of its own to shift; the copy starts on the same area.
    const transform = layer.kind === 'adjustment' ? layer.transform : { ...layer.transform, x: layer.transform.x + 24, y: layer.transform.y + 24 };
    const copy = { ...layer, id, name: `${layer.name} copy`.slice(0, 120), transform } as Layer;
    const op = { op: 'addLayer' as const, layer: copy, index: Math.max(0, working.layers.findIndex((l) => l.id === layer.id)), copyOf: layer.id };
    working = applyPatch(working, [op]);
    patch.push(op);
    ids.push(id);
  }
  return { patch, ids };
}

function IconButton({ label, icon: Icon, onClick, disabled, title }: { label: string; icon: LucideIcon; onClick: () => void; disabled: boolean; title?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={title ?? label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-7 w-7 items-center justify-center rounded border border-border text-text-2 hover:bg-surface-2 hover:text-text disabled:cursor-not-allowed disabled:text-text-3 disabled:opacity-50"
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
    </button>
  );
}

/**
 * One-click actions for the selected layer: align to the canvas, mirror, fill or fit the
 * canvas (photos), copy, and bring to the front or send to the back. Each is one saved
 * change with one history row.
 */
export function SelectionActions({
  document: doc,
  layer,
  size,
  onEdit,
  onDuplicate,
  onCopyStyle,
  onPasteStyle,
  copiedStyleFrom,
  isReadOnly,
}: {
  document: DesignDocument;
  layer: Layer;
  /** The layer's own size before its transform; null while its picture is loading. */
  size: LocalSize | null;
  onEdit: (patch: DocumentPatch, summary: string) => void;
  onDuplicate: () => void;
  /** Null when this layer has no style to copy (an adjustment). */
  onCopyStyle: (() => void) | null;
  /** Null when no style is copied or this layer cannot take it. */
  onPasteStyle: (() => void) | null;
  /** The name of the layer the copied style came from. */
  copiedStyleFrom: string | null;
  isReadOnly: boolean;
}) {
  const disabled = isReadOnly || layer.isLocked;
  const index = doc.layers.findIndex((l) => l.id === layer.id);
  const canPlace = layer.kind !== 'adjustment' && layer.kind !== 'group' && size !== null;
  const move = (transform: Layer['transform'], summary: string) => {
    const t = layer.transform;
    if (transform.x === t.x && transform.y === t.y && transform.scaleX === t.scaleX && transform.scaleY === t.scaleY && transform.rotation === t.rotation) return;
    onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { transform } }], summary);
  };
  return (
    <div className="mb-2 space-y-1.5" role="group" aria-label="Quick actions">
      {canPlace && size && (
        <div className="flex gap-1">
          {ALIGN.map((a) => (
            <IconButton key={a.edge} label={a.label} icon={a.icon} disabled={disabled} onClick={() => move(alignToCanvas(layer.transform, size, a.edge), `Aligned ${layer.name} ${a.summary}`)} />
          ))}
        </div>
      )}
      {layer.kind === 'image' && size && (
        <div className="flex items-end gap-2">
          <div className="w-24">
            <NumberField
              id="image-scale"
              label="Scale"
              suffix="%"
              value={Math.round(Math.abs(layer.transform.scaleX) * 100)}
              min={1}
              max={1000}
              disabled={disabled}
              onCommit={(v) => move(scaleAboutCentre(layer.transform, size, v / 100), `Scaled ${layer.name} to ${v}%`)}
            />
          </div>
          <p className="num pb-1.5 text-[11px] text-text-2" title="Cỡ ảnh trên khung 1280 × 720. 100% là đúng cỡ ảnh gốc.">
            {`${Math.round(size.width * Math.abs(layer.transform.scaleX))} × ${Math.round(size.height * Math.abs(layer.transform.scaleY))} px`}
          </p>
        </div>
      )}
      <div className="flex gap-1">
        {layer.kind === 'image' && size && (
          <>
            <IconButton label="Fill the canvas" title="Fill the canvas · phủ kín khung" icon={Expand} disabled={disabled} onClick={() => move(fitToCanvas(layer.transform, size, 'fill'), `Made ${layer.name} fill the canvas`)} />
            <IconButton label="Fit inside the canvas" title="Fit inside the canvas · nằm gọn trong khung" icon={Minimize2} disabled={disabled} onClick={() => move(fitToCanvas(layer.transform, size, 'fit'), `Fitted ${layer.name} inside the canvas`)} />
          </>
        )}
        {canPlace && size && (
          <IconButton label="Flip horizontally" title="Flip horizontally · lật trái phải" icon={FlipHorizontal2} disabled={disabled} onClick={() => move(flipHorizontally(layer.transform, size), `Flipped ${layer.name} horizontally`)} />
        )}
        <IconButton label="Bring to front" title="Bring to front · ]" icon={BringToFront} disabled={isReadOnly || index <= 0} onClick={() => onEdit([{ op: 'reorderLayer', layerId: layer.id, toIndex: 0 }], `Brought ${layer.name} to the front`)} />
        <IconButton
          label="Send to back"
          title="Send to back · ["
          icon={SendToBack}
          disabled={isReadOnly || index === doc.layers.length - 1}
          onClick={() => onEdit([{ op: 'reorderLayer', layerId: layer.id, toIndex: doc.layers.length - 1 }], `Sent ${layer.name} to the back`)}
        />
        {canDuplicate(layer) && <IconButton label="Duplicate" title="Duplicate · Ctrl+D" icon={Copy} disabled={disabled} onClick={onDuplicate} />}
        {onCopyStyle && <IconButton label="Copy style" title="Copy style · Ctrl+Alt+C · chép màu, viền, font, hiệu ứng, blend để dán sang layer khác" icon={Paintbrush} disabled={false} onClick={onCopyStyle} />}
        {onCopyStyle && (
          <IconButton
            label="Paste style"
            title={copiedStyleFrom ? `Paste style · Ctrl+Alt+V · dán kiểu của ${copiedStyleFrom}` : 'Paste style · bạn bấm Copy style ở một layer khác trước'}
            icon={ClipboardPaste}
            disabled={disabled || !onPasteStyle}
            onClick={() => onPasteStyle?.()}
          />
        )}
      </div>
    </div>
  );
}

/**
 * Actions for several selected layers at once. Aligning moves them together, as one block,
 * so they keep their places relative to each other. Each action is one saved change.
 */
export function MultiSelectionActions({
  layers,
  sizes,
  onEdit,
  onDuplicate,
  onDelete,
  canDelete,
  onGroup,
  onPasteStyle,
  copiedStyleFrom,
  isReadOnly,
}: {
  layers: Layer[];
  /** Each layer's own size by layer id; a layer whose picture is still loading is missing. */
  sizes: ReadonlyMap<string, LocalSize>;
  onEdit: (patch: DocumentPatch, summary: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  canDelete: boolean;
  /** Null when the layers cannot be grouped (already exactly one group). */
  onGroup: (() => void) | null;
  onPasteStyle: (() => void) | null;
  copiedStyleFrom: string | null;
  isReadOnly: boolean;
}) {
  const count = layers.length;
  const [alignTo, setAlignTo] = useState<'canvas' | 'selection'>('selection');
  const placed = layers.flatMap((l) => {
    const size = sizes.get(l.id);
    return size && l.kind !== 'adjustment' && l.kind !== 'group' && !l.isLocked ? [{ layer: l, transform: l.transform, size }] : [];
  });
  /** Moves each placed layer by its own shift, as one saved change. */
  const shiftEach = (shifts: Array<{ dx: number; dy: number }>, summary: string) => {
    const patch = placed.flatMap((p, i) => {
      const { dx, dy } = shifts[i] ?? { dx: 0, dy: 0 };
      return dx === 0 && dy === 0 ? [] : [{ op: 'updateLayer' as const, layerId: p.layer.id, changes: { transform: { ...p.transform, x: Math.round((p.transform.x + dx) * 10) / 10, y: Math.round((p.transform.y + dy) * 10) / 10 } } }];
    });
    if (patch.length > 0) onEdit(patch, summary);
  };
  const align = (edge: AlignEdge, summary: string) => {
    if (alignTo === 'selection') return shiftEach(alignEachShift(placed, edge), `Aligned ${placed.length} layers ${summary.replace('to the', 'to their')}`);
    const { dx, dy } = alignGroupShift(placed, edge);
    shiftEach(placed.map(() => ({ dx, dy })), `Aligned ${placed.length} layers ${summary}`);
  };
  const setAll = (changes: { isVisible: boolean } | { isLocked: boolean }, summary: string) => onEdit(layers.map((l) => ({ op: 'updateLayer' as const, layerId: l.id, changes })), summary);
  const allHidden = layers.every((l) => !l.isVisible);
  const allLocked = layers.every((l) => l.isLocked);
  return (
    <div className="space-y-1.5" role="group" aria-label="Actions for the selected layers">
      <div className="flex items-center gap-1" role="group" aria-label="Align to">
        <span className="text-xs text-text-2">Align to</span>
        {(['selection', 'canvas'] as const).map((to) => (
          <button
            key={to}
            type="button"
            aria-pressed={alignTo === to}
            onClick={() => setAlignTo(to)}
            title={to === 'selection' ? 'Căn các layer theo nhau, trong khung bao quanh chúng.' : 'Dời cả nhóm vào mép hoặc giữa khung ảnh, giữ nguyên vị trí giữa các layer.'}
            className={alignTo === to ? 'h-6 rounded border border-accent bg-accent-soft px-1.5 text-xs text-accent' : 'h-6 rounded border border-border-strong px-1.5 text-xs text-text-2 hover:bg-surface-2 hover:text-text'}
          >
            {to === 'selection' ? 'Each other' : 'Canvas'}
          </button>
        ))}
      </div>
      <div className="flex gap-1">
        {ALIGN.map((a) => (
          <IconButton key={a.edge} label={a.label} title={alignTo === 'selection' ? `${a.label} · theo nhau` : `${a.label} · cả nhóm theo khung`} icon={a.icon} disabled={isReadOnly || placed.length < (alignTo === 'selection' ? 2 : 1)} onClick={() => align(a.edge, a.summary)} />
        ))}
      </div>
      <div className="flex gap-1">
        <IconButton label="Distribute horizontally" title="Distribute horizontally · chia đều khoảng cách ngang, cần từ 3 layer" icon={AlignHorizontalSpaceBetween} disabled={isReadOnly || placed.length < 3} onClick={() => shiftEach(distributeShift(placed, 'horizontal'), `Spaced ${placed.length} layers evenly across`)} />
        <IconButton label="Distribute vertically" title="Distribute vertically · chia đều khoảng cách dọc, cần từ 3 layer" icon={AlignVerticalSpaceBetween} disabled={isReadOnly || placed.length < 3} onClick={() => shiftEach(distributeShift(placed, 'vertical'), `Spaced ${placed.length} layers evenly down`)} />
        <IconButton label="Group" title="Group · Ctrl+G · gom thành một nhóm trong cột Layers" icon={FolderPlus} disabled={isReadOnly || !onGroup} onClick={() => onGroup?.()} />
        <IconButton
          label="Paste style"
          title={copiedStyleFrom ? `Paste style · Ctrl+Alt+V · dán kiểu của ${copiedStyleFrom} lên ${count} layer` : 'Paste style · bạn bấm Copy style ở một layer trước'}
          icon={ClipboardPaste}
          disabled={isReadOnly || !onPasteStyle}
          onClick={() => onPasteStyle?.()}
        />
      </div>
      <div className="flex gap-1">
        <IconButton label="Duplicate" title="Duplicate · Ctrl+D" icon={Copy} disabled={isReadOnly} onClick={onDuplicate} />
        <IconButton label={allHidden ? 'Show' : 'Hide'} icon={allHidden ? Eye : EyeOff} disabled={isReadOnly} onClick={() => setAll({ isVisible: allHidden }, `${allHidden ? 'Showed' : 'Hid'} ${count} layers`)} />
        <IconButton label={allLocked ? 'Unlock' : 'Lock'} icon={allLocked ? LockOpen : Lock} disabled={isReadOnly} onClick={() => setAll({ isLocked: !allLocked }, `${allLocked ? 'Unlocked' : 'Locked'} ${count} layers`)} />
        <IconButton label="Delete" title="Delete · Del" icon={Trash2} disabled={isReadOnly || !canDelete} onClick={onDelete} />
      </div>
    </div>
  );
}
