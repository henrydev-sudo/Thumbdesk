import { applyPatch, clampRegion, provenanceLabel, uuidv7, type DesignDocument, type DocumentPatch, type Layer, type LayerChanges, type ProjectBundle, type Region, type SourceImage, type Transform } from '@thumbdesk/shared';
import { ArrowRight, Minus, Plus, Redo2, Trash2, Type, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { navigate, screenPath } from '@/lib/router';
import { layerBox } from '@/canvas/render';
import { useDocumentAssets } from '@/canvas/use-document-assets';
import { useAgentState } from '@/data/use-agent-state';
import { selectedOption, useNameMaps } from '@/data/use-project';
import { Button } from '@/components/ui/button';
import { Banner, EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { StatusDot } from '@/components/ui/status';
import { errorMessage } from '@/lib/api';
import { AiTeamPanel } from './ai-team-panel';
import { defaultCrop, EditorCanvas, type CropRect } from './editor-canvas';
import { HistoryList } from './history-panel';
import { LayersPanel } from './layers-panel';
import { buildPhotoLayer, buildTextLayer } from './new-layers';
import { OptionsStrip } from './options-strip';
import { pendingProposal } from '@/data/pending-proposal';
import { PhotoPicker } from './photo-picker';
import { PropertiesPanel } from './properties-panel';
import { SaveAsTemplate } from './save-as-template';
import { canDuplicate, duplicatePatch, SelectionActions } from './selection-actions';
import { buildAreaAdjustment, buildShape, DEFAULT_SHAPE_COLOR, dragArea, SHAPE_VARIANTS, type DragLine, type ShapeVariant } from './shape-presets';
import { ToolBar } from './tool-bar';
import { TOOLS, toolById, type ToolId } from './tools';
import { useDesignEditor } from './useDesignEditor';
import { useProjectEvents, useSelectOption } from '@/data/use-project-actions';

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2];

/** A change shown on the canvas while a handle or a slider is dragged; it is not saved yet. */
type Live = { layerId: string; changes: LayerChanges };

const DRAFT_SHAPE_ID = 'draft-shape';

function withLive(doc: DesignDocument, live: Live | null): DesignDocument {
  if (!live) return doc;
  return { ...doc, layers: doc.layers.map((l) => (l.id === live.layerId ? ({ ...l, ...live.changes } as Layer) : l)) };
}

/**
 * Layers the user can delete: shapes, adjustments and text they made with a tool, and photo
 * layers (the original photo stays in the project). Text an agent wrote is hidden, not deleted.
 */
function isDeletable(layer: Layer): boolean {
  if (layer.kind === 'text') return layer.provenance.origin === 'user';
  return layer.kind === 'shape' || layer.kind === 'adjustment' || layer.kind === 'image';
}

function TextButton({ isActive, onClick, children }: { isActive: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={isActive}
      onClick={onClick}
      className={isActive ? 'h-7 rounded border border-accent bg-accent-soft px-2 text-xs text-accent' : 'h-7 rounded border border-border-strong px-2 text-xs text-text-2 hover:bg-surface-2 hover:text-text'}
    >
      {children}
    </button>
  );
}

function transformSummary(layer: Layer, next: Transform): string {
  const t = layer.transform;
  if (Math.round(next.rotation) !== Math.round(t.rotation)) return `Rotated ${layer.name} to ${Math.round(next.rotation)}°`;
  if (Math.abs(next.scaleX - t.scaleX) > 1e-4) return `Resized ${layer.name}`;
  return `Moved ${layer.name}`;
}

export function DesignPage({ bundle }: { bundle: ProjectBundle }) {
  const projectId = bundle.project.id;
  const option = selectedOption(bundle);
  const optionId = option?.id;
  const editor = useDesignEditor(projectId, optionId);
  const agentState = useAgentState(projectId);
  const events = useProjectEvents(projectId);
  const select = useSelectOption(projectId);
  const names = useNameMaps(bundle);
  const [tool, setTool] = useState<ToolId>('move');
  const [zoomIndex, setZoomIndex] = useState(2);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [crop, setCrop] = useState<CropRect | null>(null);
  const [drag, setDrag] = useState<DragLine | null>(null);
  const [area, setArea] = useState<Region | null>(null);
  const [shapeVariant, setShapeVariant] = useState<ShapeVariant>('arrow');
  const [shapeColor, setShapeColor] = useState(DEFAULT_SHAPE_COLOR);
  const [pickedColor, setPickedColor] = useState<string | null>(null);
  const [hoverColor, setHoverColor] = useState<string | null>(null);
  const textInput = useRef<HTMLTextAreaElement>(null);
  /** Arrow-key moves in progress: shown live, saved as one change when the keys rest. */
  const nudge = useRef<{ layerId: string; dx: number; dy: number; timer: number } | null>(null);

  const doc = editor.document;
  const pending = pendingProposal(agentState.data, optionId);
  const previewDoc = useMemo(() => {
    if (!doc || !pending?.proposal.patch) return null;
    try {
      return applyPatch(doc, pending.proposal.patch);
    } catch {
      return null;
    }
  }, [doc, pending]);
  const workingDoc = doc ? withLive(doc, live) : null;
  // The shape being drawn is shown through the same renderer as the saved design.
  const draftShape = tool === 'shape' && drag ? buildShape(shapeVariant, shapeColor, drag, DRAFT_SHAPE_ID) : null;
  const shownDoc = previewDoc ?? (workingDoc && draftShape ? { ...workingDoc, layers: [draftShape, ...workingDoc.layers] } : workingDoc);
  const { assets, error: assetError, retry: retryAssets } = useDocumentAssets(shownDoc);
  const isReadOnly = Boolean(previewDoc) || agentState.isWorking;
  const selected = doc?.layers.find((l) => l.id === selectedId);

  useEffect(() => setSelectedId(null), [optionId]);
  useEffect(() => {
    if (tool === 'crop' && !crop) setCrop(defaultCrop());
    if (tool !== 'crop') setCrop(null);
  }, [tool, crop]);
  useEffect(() => {
    if (tool !== 'select') setArea(null);
    if (tool !== 'picker') setHoverColor(null);
    setDrag(null);
  }, [tool]);

  const edit = useCallback(
    (patch: DocumentPatch, summary: string) => {
      if (isReadOnly) return;
      editor.edit(patch, summary);
    },
    [editor, isReadOnly],
  );

  const commitTransform = (layerId: string, raw: Transform) => {
    setLive(null);
    const layer = doc?.layers.find((l) => l.id === layerId);
    if (!layer) return;
    const round = (v: number, places: number) => Math.round(v * 10 ** places) / 10 ** places;
    const next: Transform = { x: round(raw.x, 1), y: round(raw.y, 1), scaleX: round(raw.scaleX, 4), scaleY: round(raw.scaleY, 4), rotation: round(raw.rotation, 1) };
    const t = layer.transform;
    // Konva can report the same drag twice; a change that changes nothing is not a step.
    if (next.x === round(t.x, 1) && next.y === round(t.y, 1) && next.scaleX === round(t.scaleX, 4) && next.scaleY === round(t.scaleY, 4) && next.rotation === round(t.rotation, 1)) return;
    if (layer.kind === 'shape' && (Math.abs(next.scaleX - t.scaleX) > 1e-4 || Math.abs(next.scaleY - t.scaleY) > 1e-4)) {
      // Resizing a shape changes its width and height, so the outline keeps its width.
      const size = (v: number) => Math.min(4000, Math.max(1, round(v, 1)));
      const width = size((layer.width * next.scaleX) / t.scaleX);
      const height = size((layer.height * next.scaleY) / t.scaleY);
      edit([{ op: 'updateLayer', layerId, changes: { width, height, transform: { ...next, scaleX: t.scaleX, scaleY: t.scaleY } } }], `Resized ${layer.name} to ${Math.round(width)} × ${Math.round(height)}`);
      return;
    }
    if (layer.kind === 'text' && Math.abs(next.scaleY - layer.transform.scaleY) > 1e-4) {
      // Resizing text changes the font size, so the PSD keeps an editable size instead of a scale.
      const fontSize = Math.min(600, Math.max(4, Math.round((layer.fontSize * next.scaleY) / layer.transform.scaleY)));
      edit([{ op: 'updateLayer', layerId, changes: { fontSize, transform: { ...next, scaleX: layer.transform.scaleX, scaleY: layer.transform.scaleY } } }], `Resized ${layer.name} to ${fontSize}px`);
      return;
    }
    edit([{ op: 'updateLayer', layerId, changes: { transform: next } }], transformSummary(layer, next));
  };

  const applyCrop = () => {
    if (!doc || !crop) return;
    const k = 1280 / crop.width;
    const patch = doc.layers.flatMap((l): DocumentPatch => {
      if (l.kind !== 'adjustment') {
        return [{ op: 'updateLayer' as const, layerId: l.id, changes: { transform: { ...l.transform, x: (l.transform.x - crop.x) * k, y: (l.transform.y - crop.y) * k, scaleX: l.transform.scaleX * k, scaleY: l.transform.scaleY * k } } }];
      }
      // An area adjustment follows the picture under it; a whole-canvas one has nothing to move.
      if (!l.region) return [];
      const region = clampRegion({ x: (l.region.x - crop.x) * k, y: (l.region.y - crop.y) * k, width: l.region.width * k, height: l.region.height * k });
      return [{ op: 'updateLayer' as const, layerId: l.id, changes: { region } }];
    });
    if (patch.length > 0) edit(patch, 'Cropped to a 16:9 frame');
    setTool('move');
  };

  const finishDrag = (line: DragLine) => {
    if (tool === 'select') {
      setArea(dragArea(line));
      return;
    }
    if (tool !== 'shape') return;
    const layer = buildShape(shapeVariant, shapeColor, line, uuidv7());
    if (!layer) return;
    const label = SHAPE_VARIANTS.find((v) => v.id === shapeVariant)?.label.toLowerCase() ?? 'shape';
    edit([{ op: 'addLayer', layer, index: 0 }], `Drew ${label === 'arrow' ? 'an' : 'a'} ${label}`);
    setSelectedId(layer.id);
    setTool('move');
  };

  const adjustArea = () => {
    if (!area) return;
    const layer = buildAreaAdjustment(area);
    edit([{ op: 'addLayer', layer, index: 0 }], `Added an adjustment for a ${area.width} × ${area.height} area`);
    setSelectedId(layer.id);
    setTool('move');
  };

  const addText = () => {
    const layer = buildTextLayer();
    edit([{ op: 'addLayer', layer, index: 0 }], 'Added a text layer');
    setSelectedId(layer.id);
    setTool('move');
    // The new text is ready to be typed over in the Layers column.
    window.setTimeout(() => {
      textInput.current?.focus();
      textInput.current?.select();
    }, 0);
  };

  const addPhoto = (source: SourceImage) => {
    const layer = buildPhotoLayer(source);
    edit([{ op: 'addLayer', layer, index: 0 }], `Placed photo ${source.originalFileName} as a new layer`);
    setSelectedId(layer.id);
    setTool('move');
  };

  const moveAdjustmentToArea = () => {
    if (!area || selected?.kind !== 'adjustment' || !selected.region) return;
    edit([{ op: 'updateLayer', layerId: selected.id, changes: { region: area } }], `Moved ${selected.name} to a ${area.width} × ${area.height} area`);
    setTool('move');
  };

  const pickColor = (color: string, isPicked: boolean) => {
    setHoverColor(color);
    if (!isPicked) return;
    setPickedColor(color);
    setShapeColor(color);
  };

  /** The picked colour goes to the selected text or shape as one saved change. */
  const applyPicked = (part: 'fill' | 'outline') => {
    if (!pickedColor || !selected || selected.isLocked) return;
    if (selected.kind !== 'text' && selected.kind !== 'shape') return;
    const fallbackWidth = selected.kind === 'text' ? 6 : 8;
    const changes: LayerChanges =
      part === 'outline'
        ? { strokeColor: pickedColor, strokeWidth: selected.strokeWidth || fallbackWidth }
        : selected.kind === 'shape'
          ? { fill: pickedColor, isFilled: true }
          : { fill: pickedColor };
    edit([{ op: 'updateLayer', layerId: selected.id, changes }], `Set ${selected.name} ${part === 'fill' ? (selected.kind === 'text' ? 'color' : 'fill') : 'outline color'} to ${pickedColor}, picked from the canvas`);
  };

  const duplicateSelected = useCallback(() => {
    if (!doc || !selected || !canDuplicate(selected) || selected.isLocked || isReadOnly) return;
    const { patch, id } = duplicatePatch(doc, selected);
    edit(patch, `Duplicated ${selected.name}`);
    setSelectedId(id);
  }, [doc, selected, isReadOnly, edit]);

  /** Arrow keys: 1 unit a press, 10 with Shift. The presses of one burst are one history row. */
  const nudgeSelected = useCallback(
    (dx: number, dy: number) => {
      if (!selected || selected.isLocked || isReadOnly || selected.kind === 'adjustment' || selected.kind === 'group') return;
      const now = nudge.current?.layerId === selected.id ? nudge.current : null;
      if (nudge.current) window.clearTimeout(nudge.current.timer);
      const total = { dx: (now?.dx ?? 0) + dx, dy: (now?.dy ?? 0) + dy };
      const base = selected.transform;
      const transform = { ...base, x: base.x + total.dx, y: base.y + total.dy };
      const { id: layerId, name } = selected;
      setLive({ layerId, changes: { transform } });
      const timer = window.setTimeout(() => {
        nudge.current = null;
        setLive(null);
        edit([{ op: 'updateLayer', layerId, changes: { transform } }], `Moved ${name}`);
      }, 450);
      nudge.current = { layerId, ...total, timer };
    },
    [selected, isReadOnly, edit],
  );

  const deleteSelected = useCallback(() => {
    if (!selected || !isDeletable(selected) || selected.isLocked || isReadOnly) return;
    edit([{ op: 'removeLayer', layerId: selected.id }], `Deleted ${selected.name}`);
    setSelectedId(null);
  }, [selected, isReadOnly, edit]);

  // Undo, redo and delete from the keyboard, outside text fields.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && !e.metaKey && !e.ctrlKey) {
        if (selected && isDeletable(selected)) {
          e.preventDefault();
          deleteSelected();
        }
        return;
      }
      if (e.key === 'Escape') {
        setArea(null);
        setSelectedId(null);
        setTool('move');
        return;
      }
      const step = e.shiftKey ? 10 : 1;
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      const arrow = arrows[e.key];
      if (arrow && selected && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        nudgeSelected(arrow[0], arrow[1]);
        return;
      }
      const key = e.key.toLowerCase();
      if (!(e.metaKey || e.ctrlKey)) {
        if (e.altKey) return;
        if ((key === '[' || key === ']') && doc && selected && !isReadOnly) {
          const index = doc.layers.findIndex((l) => l.id === selected.id);
          const toIndex = key === ']' ? index - 1 : index + 1;
          if (toIndex >= 0 && toIndex < doc.layers.length) edit([{ op: 'reorderLayer', layerId: selected.id, toIndex }], `Moved ${selected.name} ${key === ']' ? 'up' : 'down'}`);
          return;
        }
        const byKey = TOOLS.find((t) => t.isReady && t.shortcut === key);
        if (byKey) setTool(byKey.id);
        return;
      }
      if (key === 'd') {
        e.preventDefault();
        duplicateSelected();
        return;
      }
      if (key === 'z' && !e.shiftKey && editor.canUndo && !isReadOnly) {
        e.preventDefault();
        editor.undo();
      } else if (((key === 'z' && e.shiftKey) || key === 'y') && editor.canRedo && !isReadOnly) {
        e.preventDefault();
        editor.redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editor, isReadOnly, selected, deleteSelected, duplicateSelected, nudgeSelected, doc, edit]);

  const viewerNames = useMemo(() => ({ ...names, viewerUserId: bundle.me.id }), [names, bundle.me.id]);
  const current = toolById(tool);

  if (!option) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <EmptyState
          className="max-w-md p-6"
          text="Chưa có phương án nào. Bạn quay lại Resources và bấm Create with AI để đội AI dựng 3 phương án."
          action={
            <Button size="sm" onClick={() => navigate(screenPath(projectId, 'resources'))}>
              Go to Resources
            </Button>
          }
        />
      </div>
    );
  }

  const zoom = ZOOMS[zoomIndex] ?? 1;
  const canUsePicked = Boolean(pickedColor && selected && !selected.isLocked && (selected.kind === 'text' || selected.kind === 'shape'));
  // The dashed outline: the area being selected, else the area of the selected adjustment.
  const shownArea = tool === 'select' ? (drag ? dragArea(drag) : area) : selected?.kind === 'adjustment' ? (selected.region ?? null) : null;
  const optionEvents = (events.data ?? []).filter((e) => e.optionId === null || e.optionId === optionId);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-11 shrink-0 items-center gap-3 border-b border-border bg-surface px-4 py-1.5">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">
            {current.label}
            {selected && <span className="ml-2 font-normal text-text-2">· {selected.name}</span>}
          </p>
          <p className="truncate text-xs text-text-2">{isReadOnly && previewDoc ? 'Đang xem trước đề xuất của AI. Bạn giữ hoặc bỏ ở cột AI team rồi chỉnh tiếp.' : current.hint}</p>
        </div>
        {tool === 'crop' && (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={applyCrop} disabled={isReadOnly}>
              Apply crop
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setTool('move')}>
              Cancel
            </Button>
          </div>
        )}
        {tool === 'select' && !isReadOnly && (
          <div className="flex items-center gap-2">
            {area && (
              <span className="num text-xs text-text-2">
                {area.width} × {area.height}
              </span>
            )}
            <Button size="sm" variant="outline" onClick={adjustArea} disabled={!area}>
              Adjust this area
            </Button>
            {selected?.kind === 'adjustment' && selected.region && !selected.isLocked && (
              <Button size="sm" variant="outline" onClick={moveAdjustmentToArea} disabled={!area} title={`Move ${selected.name} to the selected area`}>
                Move adjustment here
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setArea(null)} disabled={!area}>
              Clear
            </Button>
          </div>
        )}
        {tool === 'shape' && !isReadOnly && (
          <div className="flex items-center gap-1.5" role="group" aria-label="Shape to draw">
            {SHAPE_VARIANTS.map((v) => (
              <TextButton key={v.id} isActive={v.id === shapeVariant} onClick={() => setShapeVariant(v.id)}>
                {v.label}
              </TextButton>
            ))}
            <label className="ml-1 flex h-7 items-center gap-1.5 rounded border border-border-strong px-1.5 text-xs text-text-2">
              Color
              <input type="color" aria-label="Shape color" className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0" value={shapeColor} onChange={(e) => setShapeColor(e.target.value)} />
            </label>
          </div>
        )}
        {tool === 'text' && !isReadOnly && (
          <Button size="sm" variant="outline" onClick={addText}>
            <Type className="h-3.5 w-3.5" aria-hidden />
            Add text
          </Button>
        )}
        {tool === 'picker' && !isReadOnly && (
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1.5 text-xs text-text-2" aria-live="polite">
              <span className="h-5 w-5 rounded border border-border-strong" style={{ background: pickedColor ?? hoverColor ?? 'transparent' }} aria-hidden />
              <span className="num w-16 uppercase">{pickedColor ?? hoverColor ?? 'No color'}</span>
              {pickedColor ? 'Picked' : 'Not picked yet'}
            </span>
            <Button size="sm" variant="outline" onClick={() => applyPicked('fill')} disabled={!canUsePicked}>
              {selected?.kind === 'text' ? 'Use as text color' : 'Use as fill'}
            </Button>
            <Button size="sm" variant="outline" onClick={() => applyPicked('outline')} disabled={!canUsePicked}>
              Use as outline
            </Button>
          </div>
        )}
        <div className="flex items-center gap-1" aria-label="Zoom">
          <Button size="icon-sm" variant="ghost" aria-label="Zoom out" disabled={zoomIndex === 0} onClick={() => setZoomIndex((i) => Math.max(0, i - 1))}>
            <Minus className="h-3.5 w-3.5" aria-hidden />
          </Button>
          <button type="button" className="num w-12 text-center text-xs text-text-2 hover:text-text" onClick={() => setZoomIndex(2)} title="Fit">
            {Math.round(zoom * 100)}%
          </button>
          <Button size="icon-sm" variant="ghost" aria-label="Zoom in" disabled={zoomIndex === ZOOMS.length - 1} onClick={() => setZoomIndex((i) => Math.min(ZOOMS.length - 1, i + 1))}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
          </Button>
        </div>
        <span className="num text-xs text-text-3">1280 × 720</span>
        <span className="h-5 w-px bg-border" aria-hidden />
        {editor.status === 'saving' || editor.pendingCount > 0 ? (
          <StatusDot tone="accent" label="Saving" isPulsing />
        ) : (
          <StatusDot tone="success" label="Saved" />
        )}
        <Button size="sm" variant="outline" onClick={editor.undo} disabled={!editor.canUndo || isReadOnly} title="Ctrl+Z">
          <Undo2 className="h-3.5 w-3.5" aria-hidden />
          Undo last change
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label="Redo" title="Redo · Ctrl+Shift+Z" onClick={editor.redo} disabled={!editor.canRedo || isReadOnly}>
          <Redo2 className="h-3.5 w-3.5" aria-hidden />
        </Button>
        {option && <SaveAsTemplate bundle={bundle} optionId={option.id} optionLabel={option.label} disabled={isReadOnly || editor.pendingCount > 0} />}
        <Button variant="primary" size="md" onClick={() => navigate(screenPath(projectId, 'evaluate'))} disabled={editor.pendingCount > 0}>
          Evaluate
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Button>
      </div>

      {editor.status === 'offline' && (
        <Banner tone="warning" className="rounded-none border-x-0 border-t-0">
          Mất kết nối khi lưu. {editor.pendingCount} thao tác đang được giữ trong máy và sẽ tự lưu khi có mạng.
        </Banner>
      )}
      {editor.error && (
        <Banner tone="danger" className="rounded-none border-x-0 border-t-0" action={<Button size="sm" variant="ghost" onClick={editor.clearError}>Dismiss</Button>}>
          {editor.error}
        </Banner>
      )}

      <div className="flex min-h-0 flex-1">
        <ToolBar tool={tool} onTool={setTool} />
        <div className="relative flex min-w-0 flex-1 flex-col">
          {tool === 'photo' && (
            <PhotoPicker
              sourceImages={bundle.sourceImages}
              isDisabled={isReadOnly || !doc}
              onPick={addPhoto}
              onClose={() => setTool('move')}
              onOpenResources={() => navigate(screenPath(projectId, 'resources'))}
            />
          )}
          {editor.option.isError ? (
            <div className="flex flex-1 items-center justify-center bg-canvas-ground p-6">
              <ErrorState message={errorMessage(editor.option.error)} onRetry={() => void editor.option.refetch()} />
            </div>
          ) : assetError ? (
            <div className="flex flex-1 items-center justify-center bg-canvas-ground p-6">
              <Banner
                tone="danger"
                className="max-w-xl"
                action={
                  <Button size="sm" variant="outline" onClick={retryAssets}>
                    Try again
                  </Button>
                }
              >
                <p>{assetError}</p>
                <p className="text-xs text-text-2">Thiết kế của bạn vẫn được lưu. Bạn kiểm tra kết nối rồi bấm Try again để tải lại ảnh.</p>
              </Banner>
            </div>
          ) : !shownDoc || !assets ? (
            <div className="flex flex-1 items-center justify-center bg-canvas-ground p-6">
              <Skeleton className="aspect-video w-full max-w-[720px]" />
            </div>
          ) : (
            <EditorCanvas
              document={shownDoc}
              assets={assets}
              tool={isReadOnly ? 'zoom' : tool}
              zoom={zoom}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onLive={(l) => setLive(l ? { layerId: l.layerId, changes: { transform: l.transform } } : null)}
              area={shownArea}
              onDrag={setDrag}
              onDragEnd={finishDrag}
              onPickColor={pickColor}
              onCommit={(layerId, t) => commitTransform(layerId, t)}
              crop={crop}
              onCrop={setCrop}
              onZoom={(d) => setZoomIndex((i) => Math.min(ZOOMS.length - 1, Math.max(0, i + d)))}
              onEditText={(id) => {
                setSelectedId(id);
                window.setTimeout(() => textInput.current?.focus(), 0);
              }}
              previewLabel={previewDoc ? 'Preview of the AI change · not kept yet' : null}
            />
          )}
          {workingDoc && (
            <OptionsStrip
              options={bundle.options}
              olderOptionCount={bundle.olderOptionCount}
              selectedId={optionId}
              onSelect={(id) => id !== optionId && select.mutate(id)}
              liveDocument={workingDoc}
              phoneDocument={previewDoc ?? workingDoc}
              isDisabled={select.isPending || agentState.isWorking || editor.pendingCount > 0}
            />
          )}
        </div>

        <aside className="scrollbar-thin flex w-[250px] shrink-0 flex-col overflow-y-auto border-l border-border bg-surface" aria-label="Layers and history">
          <section className="border-b border-border p-3">
            <h2 className="text-sm font-semibold">Layers</h2>
            <p className="mb-2 text-xs text-text-2">Bấm con mắt để ẩn hoặc hiện một layer.</p>
            {doc ? (
              <LayersPanel document={doc} names={viewerNames} selectedId={selectedId} onSelect={setSelectedId} onEdit={edit} isReadOnly={isReadOnly} />
            ) : (
              <Skeleton className="h-32" />
            )}
          </section>
          {selected && (
            <section className="border-b border-border p-3" aria-label="Selected layer">
              <h2 className="mb-0.5 truncate text-sm font-semibold">{selected.name}</h2>
              <p className="mb-2 truncate text-[11px] text-text-2">{provenanceLabel(selected.provenance, viewerNames)}</p>
              {doc && <SelectionActions document={doc} layer={selected} size={assets ? layerBox(selected, assets) : null} onEdit={edit} onDuplicate={duplicateSelected} isReadOnly={isReadOnly} />}
              <PropertiesPanel key={selected.id} ref={textInput} layer={selected} onEdit={edit} onLive={(changes) => setLive(changes ? { layerId: selected.id, changes } : null)} isReadOnly={isReadOnly} />
              {isDeletable(selected) && (
                <Button size="sm" variant="ghost" className="mt-2" onClick={deleteSelected} disabled={isReadOnly || selected.isLocked} title="Delete">
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  Delete layer
                </Button>
              )}
            </section>
          )}
          <section className="p-3">
            <h2 className="text-sm font-semibold">
              History · <span className="num">{optionEvents.length}</span> steps
            </h2>
            <p className="mb-2 text-xs text-text-2">Mọi bước được lưu lại và đi kèm file xuất để chứng minh quá trình thiết kế.</p>
            <HistoryList events={optionEvents} isLoading={events.isLoading} error={events.error} onRetry={() => void events.refetch()} meId={bundle.me.id} users={bundle.users} limit={30} />
          </section>
        </aside>

        {doc && editor.version !== null ? (
          <AiTeamPanel projectId={projectId} optionId={option.id} document={doc} version={editor.version} state={agentState.data} isWorking={agentState.isWorking} hasUnsavedEdits={editor.pendingCount > 0} selected={selected} />
        ) : (
          <aside className="w-[348px] shrink-0 border-l border-border bg-surface p-4">
            <Skeleton className="h-64" />
          </aside>
        )}
      </div>
    </div>
  );
}
