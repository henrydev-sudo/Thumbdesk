import { applyPatch, provenanceLabel, type DesignDocument, type DocumentPatch, type Layer, type ProjectBundle, type Transform } from '@thumbdesk/shared';
import { ArrowRight, Minus, Plus, Redo2, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { navigate, screenPath } from '@/lib/router';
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
import { OptionsStrip } from './options-strip';
import { pendingProposal } from '@/data/pending-proposal';
import { PropertiesPanel } from './properties-panel';
import { ToolBar } from './tool-bar';
import { toolById, type ToolId } from './tools';
import { useDesignEditor } from './useDesignEditor';
import { useProjectEvents, useSelectOption } from '@/data/use-project-actions';

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2];

function withLive(doc: DesignDocument, live: { layerId: string; transform: Transform } | null): DesignDocument {
  if (!live) return doc;
  return { ...doc, layers: doc.layers.map((l) => (l.id === live.layerId ? ({ ...l, transform: live.transform } as Layer) : l)) };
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
  const [live, setLive] = useState<{ layerId: string; transform: Transform } | null>(null);
  const [crop, setCrop] = useState<CropRect | null>(null);
  const textInput = useRef<HTMLTextAreaElement>(null);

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
  const shownDoc = previewDoc ?? workingDoc;
  const { assets, error: assetError } = useDocumentAssets(shownDoc);
  const isReadOnly = Boolean(previewDoc) || agentState.isWorking;
  const selected = doc?.layers.find((l) => l.id === selectedId);

  useEffect(() => setSelectedId(null), [optionId]);
  useEffect(() => {
    if (tool === 'crop' && !crop) setCrop(defaultCrop());
    if (tool !== 'crop') setCrop(null);
  }, [tool, crop]);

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
    const patch: DocumentPatch = doc.layers
      .filter((l) => l.kind !== 'adjustment')
      .map((l) => ({
        op: 'updateLayer' as const,
        layerId: l.id,
        changes: { transform: { ...l.transform, x: (l.transform.x - crop.x) * k, y: (l.transform.y - crop.y) * k, scaleX: l.transform.scaleX * k, scaleY: l.transform.scaleY * k } },
      }));
    if (patch.length > 0) edit(patch, 'Cropped to a 16:9 frame');
    setTool('move');
  };

  // Undo and redo from the keyboard, outside text fields.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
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
  }, [editor, isReadOnly]);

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
        <div className="flex min-w-0 flex-1 flex-col">
          {editor.option.isError ? (
            <div className="flex flex-1 items-center justify-center bg-canvas-ground p-6">
              <ErrorState message={errorMessage(editor.option.error)} onRetry={() => void editor.option.refetch()} />
            </div>
          ) : assetError ? (
            <div className="flex flex-1 items-center justify-center bg-canvas-ground p-6">
              <ErrorState message={assetError} />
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
              onLive={setLive}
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
              <PropertiesPanel key={selected.id} ref={textInput} layer={selected} onEdit={edit} isReadOnly={isReadOnly} />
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
          <AiTeamPanel projectId={projectId} optionId={option.id} document={doc} version={editor.version} state={agentState.data} isWorking={agentState.isWorking} hasUnsavedEdits={editor.pendingCount > 0} />
        ) : (
          <aside className="w-[348px] shrink-0 border-l border-border bg-surface p-4">
            <Skeleton className="h-64" />
          </aside>
        )}
      </div>
    </div>
  );
}
