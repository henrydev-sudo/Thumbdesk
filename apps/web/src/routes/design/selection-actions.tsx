import { alignToCanvas, fitToCanvas, flipHorizontally, uuidv7, type AlignEdge, type DesignDocument, type DocumentPatch, type Layer, type LocalSize } from '@thumbdesk/shared';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  BringToFront,
  Copy,
  Expand,
  FlipHorizontal2,
  Minimize2,
  SendToBack,
  type LucideIcon,
} from 'lucide-react';

const ALIGN: Array<{ edge: AlignEdge; label: string; summary: string; icon: LucideIcon }> = [
  { edge: 'left', label: 'Align left', summary: 'to the left edge', icon: AlignStartVertical },
  { edge: 'center', label: 'Center horizontally', summary: 'to the horizontal centre', icon: AlignCenterVertical },
  { edge: 'right', label: 'Align right', summary: 'to the right edge', icon: AlignEndVertical },
  { edge: 'top', label: 'Align top', summary: 'to the top edge', icon: AlignStartHorizontal },
  { edge: 'middle', label: 'Center vertically', summary: 'to the vertical centre', icon: AlignCenterHorizontal },
  { edge: 'bottom', label: 'Align bottom', summary: 'to the bottom edge', icon: AlignEndHorizontal },
];

/**
 * A copy is a new layer the user makes, and the server stamps it as the user's. So only
 * layers that are already the user's own can be copied: copying an agent's text or an AI
 * cut-out would drop who made it (CLAUDE.md trust rule 3).
 */
export function canDuplicate(layer: Layer): boolean {
  // A layer an agent changed afterwards carries that in its record; a copy would lose it.
  if ((layer.provenance.editedBy ?? []).some((editor) => editor !== 'user')) return false;
  if (layer.kind === 'shape' || layer.kind === 'text') return layer.provenance.origin === 'user';
  return layer.kind === 'image' && !layer.maskFileId && layer.provenance.origin === 'user_photo' && !layer.provenance.agentId;
}

export function duplicatePatch(doc: DesignDocument, layer: Layer): { patch: DocumentPatch; id: string } {
  const id = uuidv7();
  const copy = { ...layer, id, name: `${layer.name} copy`.slice(0, 120), transform: { ...layer.transform, x: layer.transform.x + 24, y: layer.transform.y + 24 } } as Layer;
  return { patch: [{ op: 'addLayer', layer: copy, index: Math.max(0, doc.layers.findIndex((l) => l.id === layer.id)) }], id };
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
 * One-click actions for the selected layer: align to the canvas, fill or fit the canvas and
 * mirror (photos), copy, and bring to the front or send to the back. Each is one saved
 * change with one history row.
 */
export function SelectionActions({
  document: doc,
  layer,
  size,
  onEdit,
  onDuplicate,
  isReadOnly,
}: {
  document: DesignDocument;
  layer: Layer;
  /** The layer's own size before its transform; null while its picture is loading. */
  size: LocalSize | null;
  onEdit: (patch: DocumentPatch, summary: string) => void;
  onDuplicate: () => void;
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
      <div className="flex gap-1">
        {layer.kind === 'image' && size && (
          <>
            <IconButton label="Fill the canvas" title="Fill the canvas · phủ kín khung" icon={Expand} disabled={disabled} onClick={() => move(fitToCanvas(layer.transform, size, 'fill'), `Made ${layer.name} fill the canvas`)} />
            <IconButton label="Fit inside the canvas" title="Fit inside the canvas · nằm gọn trong khung" icon={Minimize2} disabled={disabled} onClick={() => move(fitToCanvas(layer.transform, size, 'fit'), `Fitted ${layer.name} inside the canvas`)} />
            <IconButton label="Flip horizontally" title="Flip horizontally · lật trái phải" icon={FlipHorizontal2} disabled={disabled} onClick={() => move(flipHorizontally(layer.transform, size), `Flipped ${layer.name} horizontally`)} />
          </>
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
      </div>
    </div>
  );
}
