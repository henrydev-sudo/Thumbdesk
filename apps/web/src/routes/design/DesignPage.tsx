import { applyPatch, CANVAS_HEIGHT, CANVAS_WIDTH, APPROVAL_THRESHOLD, OPTION_LABELS, bendCurvedArrow, clampRegion, curvedArrowHandle, groupPatch, isPhotoEditLayer, isPixelLayer, leaveGroupPatch, penLine, selectionFor, stepPatch, ungroupPatch, wholeGroupOf, withEmptyGroupsRemoved, provenanceLabel, simplifyPoints, uuidv7, type PenAnchor, type DesignDocument, type DocumentPatch, type ElementKind, type ImageLayer, type LabelPreset, type Layer, type PatchOp, type LayerChanges, type ProjectBundle, type Region, type SourceImage, type Transform } from '@thumbdesk/shared';
import { ArrowRight, Clock, History, Minus, Plus, Redo2, Sparkles, Trash2, Type, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { navigate, screenPath } from '@/lib/router';
import { layerBox } from '@/canvas/render';
import { useDocumentAssets } from '@/canvas/use-document-assets';
import { useAgentState, useRunAgent } from '@/data/use-agent-state';
import { useEvaluations } from '@/data/use-evaluations';
import { useDraftScore } from './use-draft-score';
import { priceSuffix, useCreditSummary } from '@/components/use-credits';
import { selectedOption, useNameMaps } from '@/data/use-project';
import { Button } from '@/components/ui/button';
import { Banner, EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { StatusDot } from '@/components/ui/status';
import { errorMessage } from '@/lib/api';
import { AiTeamPanel } from './ai-team-panel';
import { defaultCrop, EditorCanvas, isMovable, type CropRect, type LayerMove, type StrokeLook } from './editor-canvas';
import { copyStyle, pasteStyleChanges, type LayerStyle } from './layer-style';
import { brushStroke, cloneStroke, eraserStroke, lassoOutline, outlineCut, outlineShape, RETOUCH_STRENGTHS, retouchStroke, type HandResult, type RetouchStrength } from './hand-tools';
import { HistoryPanel } from './history-panel';
import { useSidePanels } from './use-side-panels';
import { AiTeamRail } from './ai-team-rail';
import { AiEditActions, photoEditMenuItems, RemoveWithAiButton, usePhotoEdits } from './ai-edit-actions';
import { LayerName } from './layer-name';
import { LayersPanel } from './layers-panel';
import { buildPhotoLayer, buildPhotoLayerAt, buildTextLayer } from './new-layers';
import { useDesignClipboard } from './use-design-clipboard';
import { CompareOptions } from './compare-options';
import { OptionsStrip } from './options-strip';
import { pendingProposal } from '@/data/pending-proposal';
import { PhotoPicker } from './photo-picker';
import { ElementsPicker } from './elements-picker';
import { buildElementLayer, labelPatch } from './element-layers';
import { magnifyPatch, splitLabels, splitPatch, type RingColor } from './photo-actions';
import { useOpenPsd } from './use-open-psd';
import { PropertiesPanel } from './properties-panel';
import { SaveAsTemplate } from './save-as-template';
import { canDuplicate, duplicatePatch, MultiSelectionActions, SelectionActions } from './selection-actions';
import { buildAreaAdjustment, buildShape, DEFAULT_SHAPE_COLOR, dragArea, SHAPE_VARIANTS, type DragLine, type ShapeVariant } from './shape-presets';
import { ToolBar } from './tool-bar';
import { toolById, type ToolId } from './tools';
import { isToolShortcut, matchShortcut, toolOfShortcut, type KeyHandlerId } from './design-shortcuts';
import { KeyboardShortcutsButton, openKeyboardShortcuts } from '@/components/keyboard-shortcuts';
import { useDesignEditor } from './useDesignEditor';
import { useProjectEvents, useSelectOption } from '@/data/use-project-actions';

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2];

/** A change shown on the canvas while a handle or a slider is dragged; it is not saved yet. */
type Live = { layerId: string; changes: LayerChanges };

const DRAFT_SHAPE_ID = 'draft-shape';
const DURATION_LABEL_KEY = 'thumbdesk.showDurationLabel';

function withLive(doc: DesignDocument, live: Live[] | null): DesignDocument {
  if (!live || live.length === 0) return doc;
  const byId = new Map(live.map((l) => [l.layerId, l.changes]));
  return { ...doc, layers: doc.layers.map((l) => (byId.has(l.id) ? ({ ...l, ...byId.get(l.id) } as Layer) : l)) };
}

const round = (v: number, places: number) => Math.round(v * 10 ** places) / 10 ** places;

/**
 * Layers the user can delete: shapes, brush drawings, adjustments and text they made with a
 * tool, and photo layers (the original photo stays in the project). Text an agent wrote is
 * hidden, not deleted; a copy the user made of it can be deleted.
 */
function isDeletable(layer: Layer): boolean {
  if (layer.kind === 'text') return layer.provenance.origin === 'user' || layer.provenance.copyOf !== undefined;
  return layer.kind === 'shape' || layer.kind === 'paint' || layer.kind === 'adjustment' || layer.kind === 'image';
}

function SizeField({ id, label, value, min, max, onChange }: { id: string; label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label htmlFor={id} className="flex h-7 items-center gap-1.5 rounded border border-border-strong px-1.5 text-xs text-text-2">
      {label}
      <input id={id} type="range" className="h-4 w-20 accent-accent" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="num w-7 text-right">{value}</span>
    </label>
  );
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
  const runAgent = useRunAgent(projectId);
  const placeRun = useRunAgent(projectId);
  const draftScoring = useDraftScore(projectId);
  const evaluations = useEvaluations(projectId);
  const credits = useCreditSummary().data;
  const names = useNameMaps(bundle);
  const [tool, setTool] = useState<ToolId>('move');
  const [zoomIndex, setZoomIndex] = useState(2);
  const [isComparing, setIsComparing] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [live, setLive] = useState<Live[] | null>(null);
  /** The layer effect open in Properties, picked there or from its row in Layers. */
  const [openEffect, setOpenEffect] = useState<{ layerId: string; effectId: string } | null>(null);
  const [crop, setCrop] = useState<CropRect | null>(null);
  const [drag, setDrag] = useState<DragLine | null>(null);
  const [area, setArea] = useState<Region | null>(null);
  const [shapeVariant, setShapeVariant] = useState<ShapeVariant>('arrow');
  const [shapeColor, setShapeColor] = useState(DEFAULT_SHAPE_COLOR);
  const [isHandDrawn, setIsHandDrawn] = useState(false);
  const [isElementsOpen, setIsElementsOpen] = useState(false);
  const [ringColor, setRingColor] = useState<RingColor>('white');
  /** "Place with AI": offered right after a photo layer is added, until it is used or dismissed. */
  const [placeOffer, setPlaceOffer] = useState<{ layerId: string; name: string } | null>(null);
  const [pickedColor, setPickedColor] = useState<string | null>(null);
  const [hoverColor, setHoverColor] = useState<string | null>(null);
  const [brushSize, setBrushSize] = useState(24);
  const [eraserSize, setEraserSize] = useState(48);
  const [eraserSoftness, setEraserSoftness] = useState(0);
  const [retouchSize, setRetouchSize] = useState(64);
  const [retouchStrength, setRetouchStrength] = useState<RetouchStrength>('medium');
  /** Retouch: soften, or paint over with another part of the photo. */
  const [retouchMode, setRetouchMode] = useState<'smooth' | 'clone'>('smooth');
  /** Clone: where the sample is taken (canvas units), and once the first line is drawn, how far from the line it is. */
  const [cloneSource, setCloneSource] = useState<{ x: number; y: number } | null>(null);
  const [cloneOffset, setCloneOffset] = useState<{ x: number; y: number } | null>(null);
  const [isPickingSource, setIsPickingSource] = useState(false);
  /** A finished Lasso or Pen outline, in design units, waiting for the user to say what to do with it. */
  const [outline, setOutline] = useState<number[] | null>(null);
  /** The points the Pen has placed so far; a point dragged out has a handle and makes a curve. */
  const [penAnchors, setPenAnchors] = useState<PenAnchor[]>([]);
  const penOutline = useMemo(() => penLine(penAnchors, true), [penAnchors]);
  /** What a hand tool needs before it can work, e.g. a selected photo layer. */
  const [notice, setNotice] = useState<string | null>(null);
  const [showDurationLabel, setShowDurationLabel] = useState(() => window.localStorage.getItem(DURATION_LABEL_KEY) === '1');
  /** A project started from an earlier design says so until the user dismisses it (docs/12 #4). */
  const copiedNoteKey = `thumbdesk.copiedNote.${projectId}`;
  const [isCopiedNoteOpen, setIsCopiedNoteOpen] = useState(() => Boolean(bundle.project.copiedFromProjectId) && window.localStorage.getItem(copiedNoteKey) !== 'dismissed');
  const panels = useSidePanels();
  const textInput = useRef<HTMLTextAreaElement>(null);
  /** Arrow-key moves in progress: shown live, saved as one change when the keys rest. */
  const nudge = useRef<{ key: string; dx: number; dy: number; timer: number } | null>(null);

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
  const draftShape = tool === 'shape' && drag ? buildShape(shapeVariant, shapeColor, drag, DRAFT_SHAPE_ID, isHandDrawn) : null;
  const shownDoc = previewDoc ?? (workingDoc && draftShape ? { ...workingDoc, layers: [draftShape, ...workingDoc.layers] } : workingDoc);
  const { assets, error: assetError, retry: retryAssets } = useDocumentAssets(shownDoc);
  const isReadOnly = Boolean(previewDoc) || agentState.isWorking;
  // More like this: the project keeps at most OPTION_LABELS.length options (A to X).
  const isOptionsFull = bundle.options.length + bundle.olderOptionCount >= OPTION_LABELS.length;
  const moreLikeThis = {
    label: `More like this${priceSuffix(credits, ['idea'])}`,
    isDisabled: !optionId || isOptionsFull || agentState.isWorking || runAgent.isPending || Boolean(pending) || editor.pendingCount > 0,
    reason: isOptionsFull
      ? `Dự án đã có ${OPTION_LABELS.length} phương án, là mức tối đa nên không thêm biến thể được.`
      : pending
        ? 'Giữ hoặc bỏ đề xuất trước'
        : runAgent.error
          ? errorMessage(runAgent.error)
          : null,
    onRun: () => optionId && runAgent.mutate({ agentId: 'idea', optionId, input: { mode: 'variants' } }),
  };
  // Draft score (docs/12 #13): the score the open option has now, draft or full, and a quick draft.
  const shownScore = evaluations.data?.find((e) => e.optionId === optionId);
  const shownEvaluation = shownScore?.isCurrent ? shownScore.evaluation : null;
  const isDraftScoring = draftScoring.isPending || Boolean(agentState.data?.latest.some((r) => r.id === draftScoring.data?.id && r.status === 'running'));
  const draftScore = {
    label: `Draft score${priceSuffix(credits, ['critic_draft'])}`,
    isDisabled: !optionId || Boolean(shownScore?.isKept) || agentState.isWorking || draftScoring.isPending || Boolean(pending) || editor.pendingCount > 0,
    reason: shownScore?.isKept ? null : draftScoring.error ? errorMessage(draftScoring.error) : null,
    onRun: () => optionId && draftScoring.mutate(optionId),
    status: isDraftScoring
      ? { tone: 'accent' as const, label: 'Scoring…', isPulsing: true }
      : shownEvaluation
        ? {
            tone: shownEvaluation.isDraft || shownEvaluation.isSimulated ? ('warning' as const) : shownEvaluation.total >= APPROVAL_THRESHOLD ? ('success' as const) : ('danger' as const),
            label: `${shownEvaluation.total}/100 · ${shownEvaluation.isDraft ? 'Draft score' : shownScore?.isKept ? 'Full score, kept' : 'Full score'}${shownEvaluation.isSimulated ? ', simulated' : ''}`,
            isPulsing: false,
          }
        : null,
  };
  const selectedLayers = useMemo(() => (doc ? doc.layers.filter((l) => selectedIds.includes(l.id)) : []), [doc, selectedIds]);
  /** The one selected layer; undefined when none or several are selected. */
  const selected = selectedLayers.length === 1 ? selectedLayers[0] : undefined;
  const selectedId = selected?.id ?? null;
  const setSelectedId = useCallback((id: string | null) => setSelectedIds(id ? [id] : []), []);
  const selectLayer = useCallback((id: string | null, isAdditive: boolean) => {
    setSelectedIds((now) => (id === null ? [] : isAdditive ? (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]) : [id]));
  }, []);

  /** A plain click on the canvas picks a grouped layer's whole group; Ctrl or Cmd picks the layer alone. */
  const selectFromCanvas = useCallback(
    (id: string | null, isAdditive: boolean, isDirect = false) => {
      const layer = id && doc ? doc.layers.find((l) => l.id === id) : undefined;
      if (!layer || !doc || isAdditive || isDirect || !layer.groupId) return selectLayer(id, isAdditive);
      setSelectedIds(selectionFor(doc, layer));
    },
    [doc, selectLayer],
  );

  useEffect(() => setSelectedIds([]), [optionId]);
  useEffect(() => {
    if (tool === 'crop' && !crop) setCrop(defaultCrop());
    if (tool !== 'crop') setCrop(null);
  }, [tool, crop]);
  useEffect(() => {
    if (tool !== 'select') setArea(null);
    if (tool !== 'picker') setHoverColor(null);
    setDrag(null);
    setOutline(null);
    setPenAnchors([]);
    setNotice(null);
  }, [tool]);
  useEffect(() => window.localStorage.setItem(DURATION_LABEL_KEY, showDurationLabel ? '1' : '0'), [showDurationLabel]);
  // A proposal waiting for a decision opens the AI team, where it is kept or discarded.
  const pendingRunId = pending?.id ?? null;
  const { showAiTeam } = panels;
  useEffect(() => {
    if (pendingRunId) showAiTeam(true);
  }, [pendingRunId, showAiTeam]);
  /** AI photo edits (docs/12 #1, #11); their progress and proposal show in the AI team panel. */
  const photoEdits = usePhotoEdits({ projectId, optionId, state: agentState.data, isBusy: agentState.isWorking, hasPending: Boolean(pending), hasUnsavedEdits: editor.pendingCount > 0, onStarted: () => showAiTeam(true) });
  /** The photo layer whose "Edit face" form is open in Properties. */
  const [faceFormLayerId, setFaceFormLayerId] = useState<string | null>(null);
  /**
   * The new layer of a photo edit waiting for a decision. Once it is in the saved design (the
   * user kept it), it becomes the selected layer in place of the photo it hid.
   */
  const pendingEditLayerId = useRef<string | null>(null);
  useEffect(() => {
    const add = pending?.proposal.patch?.[0];
    if (add?.op === 'addLayer' && isPhotoEditLayer(add.layer)) pendingEditLayerId.current = add.layer.id;
  }, [pending]);
  useEffect(() => {
    const id = pendingEditLayerId.current;
    if (pending || !id || !doc) return;
    if (doc.layers.some((l) => l.id === id)) {
      setSelectedIds([id]);
      pendingEditLayerId.current = null;
    }
  }, [pending, doc]);
  /** A photo's own size in pixels, once its picture has loaded. */
  const pictureSize = (layer: Layer) => {
    const img = layer.kind === 'image' ? assets?.get(layer.fileId) : undefined;
    return img ? { width: img.width, height: img.height } : null;
  };

  const edit = useCallback(
    (patch: DocumentPatch, summary: string) => {
      if (isReadOnly) return;
      editor.edit(patch, summary);
    },
    [editor, isReadOnly],
  );

  /**
   * What a move, resize or turn on the canvas changes on one layer. Konva reports a resize as
   * a scale; shapes take it as a new width and height (the outline keeps its width) and text
   * as a new font size (the PSD keeps an editable size). Null when nothing changed: Konva
   * can report the same drag twice.
   */
  const transformChange = (layer: Layer, raw: Transform): { changes: LayerChanges; summary: string } | null => {
    const next: Transform = { x: round(raw.x, 1), y: round(raw.y, 1), scaleX: round(raw.scaleX, 4), scaleY: round(raw.scaleY, 4), rotation: round(raw.rotation, 1) };
    const t = layer.transform;
    if (next.x === round(t.x, 1) && next.y === round(t.y, 1) && next.scaleX === round(t.scaleX, 4) && next.scaleY === round(t.scaleY, 4) && next.rotation === round(t.rotation, 1)) return null;
    if (layer.kind === 'shape' && (Math.abs(next.scaleX - t.scaleX) > 1e-4 || Math.abs(next.scaleY - t.scaleY) > 1e-4)) {
      const size = (v: number) => Math.min(4000, Math.max(1, round(v, 1)));
      const width = size((layer.width * next.scaleX) / t.scaleX);
      const height = size((layer.height * next.scaleY) / t.scaleY);
      return { changes: { width, height, transform: { ...next, scaleX: t.scaleX, scaleY: t.scaleY } }, summary: `Resized ${layer.name} to ${Math.round(width)} × ${Math.round(height)}` };
    }
    if (layer.kind === 'text' && Math.abs(next.scaleY - t.scaleY) > 1e-4) {
      const fontSize = Math.min(600, Math.max(4, Math.round((layer.fontSize * next.scaleY) / t.scaleY)));
      return { changes: { fontSize, transform: { ...next, scaleX: t.scaleX, scaleY: t.scaleY } }, summary: `Resized ${layer.name} to ${fontSize}px` };
    }
    return { changes: { transform: next }, summary: transformSummary(layer, next) };
  };

  /** A drag, a resize or a turn from the canvas. Several layers changed together are one step. */
  const commitMoves = (moves: LayerMove[], kind: 'move' | 'transform') => {
    setLive(null);
    if (kind === 'transform' || moves.length === 1) {
      const steps = moves.flatMap((m) => {
        const layer = doc?.layers.find((l) => l.id === m.layerId);
        const change = layer ? transformChange(layer, m.transform) : null;
        return layer && change ? [{ layer, ...change }] : [];
      });
      const first = steps[0];
      if (!first) return;
      const isTurn = steps.every((s) => s.changes.transform && Math.round(s.changes.transform.rotation) !== Math.round(s.layer.transform.rotation));
      const summary = steps.length === 1 ? first.summary : isTurn ? `Rotated ${steps.length} layers` : `Resized ${steps.length} layers`;
      edit(
        steps.map((s): PatchOp => ({ op: 'updateLayer', layerId: s.layer.id, changes: s.changes })),
        summary,
      );
      return;
    }
    const patch = moves.flatMap((m): DocumentPatch => {
      const layer = doc?.layers.find((l) => l.id === m.layerId);
      if (!layer) return [];
      const transform = { ...layer.transform, x: round(m.transform.x, 1), y: round(m.transform.y, 1) };
      return transform.x === round(layer.transform.x, 1) && transform.y === round(layer.transform.y, 1) ? [] : [{ op: 'updateLayer', layerId: layer.id, changes: { transform } }];
    });
    if (patch.length > 0) edit(patch, `Moved ${patch.length} layers`);
  };

  /** Saves what a hand tool made, or shows what it needs first. */
  const applyHand = (result: HandResult): boolean => {
    if ('notice' in result) {
      setNotice(result.notice);
      return false;
    }
    if ('needsMerge' in result) return false;
    setNotice(null);
    edit(result.patch, result.summary);
    if (result.selectId) setSelectedId(result.selectId);
    return true;
  };

  /**
   * Runs a hand tool on the selected layer. A layer at its mark limit has its marks merged
   * into a new picture first, and the tool then runs again on the merged layer; while that
   * merge is under way, more lines on the layer wait for it too, so none is worked out on
   * marks the merge is about to clear.
   */
  const runHand = (make: (layer: Layer | undefined) => HandResult): boolean => {
    if (isReadOnly) return false;
    const layerId = selected?.id;
    const afterMerge = (merged: DesignDocument) => {
      const result = make(merged.layers.find((l) => l.id === layerId));
      if ('notice' in result) setNotice(result.notice);
      if ('notice' in result || 'needsMerge' in result) return null;
      if (result.selectId) setSelectedId(result.selectId);
      return { patch: result.patch, summary: result.summary };
    };
    if (layerId && editor.mergingLayerIds.includes(layerId)) {
      editor.mergeEdits(layerId, afterMerge);
      return true;
    }
    const result = make(selected);
    if ('needsMerge' in result) {
      setNotice(null);
      editor.mergeEdits(result.needsMerge, afterMerge);
      return true;
    }
    return applyHand(result);
  };

  const finishStroke = (points: number[]) => {
    if (isReadOnly || points.length < 2) return;
    if (tool === 'lasso') setOutline(lassoOutline(points));
    else if (tool === 'brush') applyHand(brushStroke(selected, points, shapeColor, brushSize));
    else if (tool === 'eraser') runHand((layer) => eraserStroke(layer, points, eraserSize, eraserSoftness / 100));
    else if (tool === 'retouch' && retouchMode === 'clone') {
      if (!cloneSource) {
        setNotice('Bạn giữ Alt (Option trên Mac) rồi bấm vào chỗ ảnh đẹp để lấy mẫu, hoặc bấm Pick source rồi bấm vào ảnh. Sau đó kéo qua chỗ cần che.');
        return;
      }
      // The first line fixes the distance to the sample; later lines keep it, so the sample moves along with the brush.
      const offset = cloneOffset ?? { x: cloneSource.x - (points[0] ?? 0), y: cloneSource.y - (points[1] ?? 0) };
      if (runHand((layer) => cloneStroke(layer, points, retouchSize, offset))) setCloneOffset(offset);
    } else if (tool === 'retouch') runHand((layer) => retouchStroke(layer, points, retouchSize, retouchStrength));
  };

  const pickCloneSource = (p: { x: number; y: number }) => {
    setCloneSource(p);
    setCloneOffset(null);
    setIsPickingSource(false);
    setNotice(null);
  };

  const closePen = useCallback(() => {
    // Three points, or two with a curve between them, make an area.
    const canClose = penAnchors.length >= 3 || (penAnchors.length === 2 && penAnchors.some((a) => a.hx || a.hy));
    if (!canClose || penOutline.length < 6) return;
    setOutline(simplifyPoints(penOutline, 0.3));
    setPenAnchors([]);
  }, [penAnchors, penOutline]);

  const addPenPoint = (p: { x: number; y: number }) => {
    setOutline(null);
    setPenAnchors((now) => {
      const last = now.at(-1);
      // The second click of a double click lands on the first; it adds nothing.
      const isRepeat = last !== undefined && Math.hypot(p.x - last.x, p.y - last.y) < 2;
      return isRepeat || now.length >= 120 ? now : [...now, { x: round(p.x, 1), y: round(p.y, 1), hx: 0, hy: 0 }];
    });
  };

  /** Dragging after placing a point pulls out its handle: the line curves through the point. */
  const pullPenHandle = (p: { x: number; y: number }) => {
    setPenAnchors((now) => {
      const last = now.at(-1);
      if (!last) return now;
      const hx = round(p.x - last.x, 1);
      const hy = round(p.y - last.y, 1);
      // A tiny drag is a shaky click: the point stays a corner.
      const handle = Math.hypot(hx, hy) < 3 ? { hx: 0, hy: 0 } : { hx, hy };
      return [...now.slice(0, -1), { ...last, ...handle }];
    });
  };

  const cutToOutline = (isKept: boolean) => {
    if (outline && runHand((layer) => outlineCut(layer, outline, isKept))) setOutline(null);
  };

  const shapeFromOutline = () => {
    if (!outline) return;
    applyHand(outlineShape(outline, shapeColor));
    setOutline(null);
    setTool('move');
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
    const layer = buildShape(shapeVariant, shapeColor, line, uuidv7(), isHandDrawn);
    if (!layer) return;
    const label = SHAPE_VARIANTS.find((v) => v.id === shapeVariant)?.label.toLowerCase() ?? 'shape';
    edit([{ op: 'addLayer', layer, index: 0 }], `Drew ${label === 'arrow' ? 'an' : 'a'} ${isHandDrawn && shapeVariant === 'curved' ? 'hand-drawn ' : ''}${label}`);
    setSelectedId(layer.id);
    setTool('move');
  };

  /** Magnify this area (docs/12 #9): the selected photo again, twice as big, in a circle beside the area. */
  const magnifyArea = () => {
    if (!doc || !area) return;
    if (selected?.kind !== 'image') {
      setNotice('Bạn chọn layer ảnh cần phóng to ở cột Layers, rồi khoanh vùng trên ảnh đó.');
      return;
    }
    const { patch, ids } = magnifyPatch(doc, selected, area, ringColor);
    edit(patch, `Magnified a ${area.width} × ${area.height} area of ${selected.name}`);
    setSelectedIds(ids);
    setTool('move');
  };

  /** Before / after split (docs/12 #9): the two selected photos, else the two added last. */
  const splitPhotos = () => {
    if (!doc) return;
    const chosen = selectedLayers.filter((l): l is ImageLayer => l.kind === 'image');
    // Layer ids are time-ordered, so the largest ids are the photos added last.
    const latest = doc.layers.filter((l): l is ImageLayer => l.kind === 'image' && l.isVisible).sort((a, b) => (a.id < b.id ? 1 : -1));
    const pair = chosen.length === 2 ? chosen : latest.slice(0, 2);
    const [first, second] = [...pair].sort((a, b) => (a.id < b.id ? -1 : 1));
    if (!first || !second) {
      setNotice('Before / after cần hai layer ảnh. Bạn thêm ảnh bằng Add image rồi thử lại.');
      return;
    }
    if (pair.some((l) => l.isLocked)) {
      setNotice('Một trong hai ảnh đang khoá. Bạn mở khoá ở cột Layers rồi thử lại.');
      return;
    }
    if (pair.some((l) => !assets?.get(l.fileId))) {
      setNotice('Ảnh chưa tải xong. Bạn đợi một chút rồi thử lại.');
      return;
    }
    const labels = splitLabels(`${bundle.project.videoTitle} ${bundle.project.description}`, bundle.channel.identity?.textCase ?? 'upper');
    const { patch, ids } = splitPatch(doc, first, second, labels, (l) => layerBox(l, assets ?? new Map()));
    edit(patch, `Made a before / after split of ${first.name} and ${second.name}`);
    setSelectedIds(ids);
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

  /** Adds a ready-made icon or emoji (docs/12 #7) in the middle of the design. Icons take the shape colour. */
  const addElement = (kind: ElementKind, glyphId: string) => {
    const layer = buildElementLayer(kind, glyphId, shapeColor);
    if (!layer) return;
    edit([{ op: 'addLayer', layer, index: 0 }], `Added ${kind === 'icon' ? 'the icon' : 'the emoji'} ${layer.name.split(' · ')[1] ?? glyphId}`);
    setSelectedId(layer.id);
    setTool('move');
  };

  /** Adds a ready-made label: a box and its words, grouped. */
  const addLabel = (preset: LabelPreset) => {
    if (!doc) return;
    const { patch, ids } = labelPatch(doc, preset, (text) => layerBox(text, new Map()));
    edit(patch, `Added the label ${preset.text}`);
    setSelectedIds(ids);
    setTool('move');
  };

  /** Bends the selected curved arrow: shown live while its middle handle moves, saved on release. */
  const bendArrow = (point: { x: number; y: number }, isDone: boolean) => {
    if (selected?.kind !== 'shape' || selected.shape !== 'curvedArrow') return;
    const changes = bendCurvedArrow(selected, point);
    if (!isDone) {
      setLive([{ layerId: selected.id, changes }]);
      return;
    }
    setLive(null);
    edit([{ op: 'updateLayer', layerId: selected.id, changes }], `Bent ${selected.name}`);
  };
  const liveSelected = selected && workingDoc ? workingDoc.layers.find((l) => l.id === selected.id) : undefined;
  const bendHandle =
    tool === 'move' && !isReadOnly && liveSelected?.kind === 'shape' && liveSelected.shape === 'curvedArrow' && !liveSelected.isLocked && liveSelected.isVisible
      ? { point: curvedArrowHandle(liveSelected), onBend: bendArrow }
      : null;

  /** Places an original as a new layer. A picture just uploaded keeps the panel open for the next one. */
  /**
   * The one place a new photo layer is added (picked, uploaded, and later pasted or dropped).
   * It also offers "Place with AI" for that layer; nothing runs until the user asks.
   */
  const addPhoto = (source: SourceImage, isKeepingPanel = false) => {
    const layer = buildPhotoLayer(source);
    edit([{ op: 'addLayer', layer, index: 0 }], `Placed photo ${source.originalFileName} as a new layer`);
    setSelectedId(layer.id);
    setPlaceOffer({ layerId: layer.id, name: layer.name });
    placeRun.reset();
    if (!isKeepingPanel) setTool('move');
  };
  // The offer goes when its layer is no longer on the open option (deleted, undone, other option).
  const placeTarget = placeOffer && doc?.layers.some((l) => l.id === placeOffer.layerId && l.kind === 'image') ? placeOffer : null;
  const placeWithAi = () => {
    if (!optionId || !placeTarget) return;
    placeRun.mutate({ agentId: 'layout', optionId, input: { focusLayerId: placeTarget.layerId } }, { onSuccess: () => setPlaceOffer(null) });
  };

  // Copy and paste of layers and pictures, and image files dropped on the canvas (docs/12 #6).
  const clipboard = useDesignClipboard({
    bundle,
    optionId,
    optionLabel: option?.label,
    selectedLayers,
    isEnabled: !isReadOnly && Boolean(doc),
    isEditorIdle: editor.pendingCount === 0,
    onPlace: (source, point) => {
      const layer = point ? buildPhotoLayerAt(source, point) : buildPhotoLayer(source);
      edit([{ op: 'addLayer', layer, index: 0 }], `Placed photo ${source.originalFileName} as a new layer${point ? ', where it was dropped' : ', pasted from the clipboard'}`);
      setSelectedId(layer.id);
      setPlaceOffer({ layerId: layer.id, name: layer.name });
      placeRun.reset();
    },
    onPasted: (ids) => {
      setSelectedIds(ids);
      setTool('move');
    },
  });
  const dropOnCanvas = (e: DragEvent<HTMLDivElement>) => {
    // The Add image panel takes its own drops.
    if (e.defaultPrevented) return;
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    e.preventDefault();
    const canvas = e.currentTarget.querySelector('canvas[aria-label^="Design canvas"]');
    const box = canvas?.getBoundingClientRect();
    const isInside = box && e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
    const point = isInside ? { x: ((e.clientX - box.left) / box.width) * CANVAS_WIDTH, y: ((e.clientY - box.top) / box.height) * CANVAS_HEIGHT } : { x: CANVAS_WIDTH / 2, y: CANVAS_HEIGHT / 2 };
    clipboard.dropFiles(files, point);
  };

  const psd = useOpenPsd({
    bundle,
    edit,
    onOpened: (layerIds) => {
      setSelectedIds(layerIds);
      setTool('move');
    },
  });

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

  const duplicateLayers = useCallback(
    (from: Layer[]) => {
      const layers = from.filter((l) => canDuplicate(l) && !l.isLocked);
      if (!doc || layers.length === 0 || isReadOnly) return;
      const { patch, ids } = duplicatePatch(doc, layers);
      edit(patch, layers.length === 1 ? `Duplicated ${layers[0]?.name}` : `Duplicated ${layers.length} layers`);
      setSelectedIds(ids);
    },
    [doc, isReadOnly, edit],
  );
  const duplicateSelected = useCallback(() => duplicateLayers(selectedLayers), [duplicateLayers, selectedLayers]);

  // Copy style / Paste style (docs/11): kept in the page while it is open.
  const [copiedStyle, setCopiedStyle] = useState<LayerStyle | null>(null);
  const copySelectedStyle = useCallback(() => {
    const style = selected ? copyStyle(selected) : null;
    if (style) {
      setCopiedStyle(style);
      setNotice(`Đã chép kiểu của ${style.fromName}. Bạn chọn layer khác rồi bấm Paste style (Ctrl+Alt+V).`);
    }
  }, [selected]);
  const pasteStyleTo = useCallback(
    (layers: Layer[]) => {
      if (!copiedStyle || isReadOnly) return;
      const patch = layers.flatMap((l): PatchOp[] => {
        const changes = l.isLocked ? null : pasteStyleChanges(copiedStyle, l);
        return changes ? [{ op: 'updateLayer', layerId: l.id, changes }] : [];
      });
      if (patch.length > 0) edit(patch, `Pasted the style of ${copiedStyle.fromName} on ${patch.length === 1 ? layers.find((l) => l.id === (patch[0] as { layerId: string }).layerId)?.name : `${patch.length} layers`}`);
    },
    [copiedStyle, isReadOnly, edit],
  );
  const canPasteOn = (layers: Layer[]) => Boolean(copiedStyle) && layers.some((l) => !l.isLocked && copiedStyle !== null && pasteStyleChanges(copiedStyle, l) !== null);
  const groupSelected = useCallback(() => {
    if (!doc || isReadOnly) return;
    const patch = groupPatch(doc, selectedLayers.map((l) => l.id));
    if (patch) edit(patch, `Grouped ${selectedLayers.length} layers`);
  }, [doc, isReadOnly, selectedLayers, edit]);

  /** Arrow keys: 1 unit a press, 10 with Shift. The presses of one burst are one history row. */
  const nudgeSelected = useCallback(
    (dx: number, dy: number) => {
      const layers = selectedLayers.filter(isMovable);
      if (layers.length === 0 || isReadOnly) return;
      const key = layers.map((l) => l.id).join(',');
      const now = nudge.current?.key === key ? nudge.current : null;
      if (nudge.current) window.clearTimeout(nudge.current.timer);
      const total = { dx: (now?.dx ?? 0) + dx, dy: (now?.dy ?? 0) + dy };
      const moves = layers.map((l) => ({ layerId: l.id, changes: { transform: { ...l.transform, x: l.transform.x + total.dx, y: l.transform.y + total.dy } } }));
      const summary = layers.length === 1 ? `Moved ${layers[0]?.name}` : `Moved ${layers.length} layers`;
      setLive(moves);
      const timer = window.setTimeout(() => {
        nudge.current = null;
        setLive(null);
        edit(moves.map((m) => ({ op: 'updateLayer' as const, ...m })), summary);
      }, 450);
      nudge.current = { key, ...total, timer };
    },
    [selectedLayers, isReadOnly, edit],
  );

  const deletable = useMemo(() => selectedLayers.filter((l) => isDeletable(l) && !l.isLocked), [selectedLayers]);
  const deleteLayers = useCallback(
    (from: Layer[]) => {
      const layers = from.filter((l) => isDeletable(l) && !l.isLocked);
      if (layers.length === 0 || isReadOnly) return;
      if (!doc) return;
      edit(withEmptyGroupsRemoved(doc, layers.map((l) => ({ op: 'removeLayer' as const, layerId: l.id }))), layers.length === 1 ? `Deleted ${layers[0]?.name}` : `Deleted ${layers.length} layers`);
      setSelectedIds((now) => now.filter((id) => !layers.some((l) => l.id === id)));
    },
    [doc, isReadOnly, edit],
  );
  const deleteSelected = useCallback(() => deleteLayers(deletable), [deleteLayers, deletable]);

  // Keyboard shortcuts, outside text fields. What each key does is in design-shortcuts.ts, the
  // same table the "Keyboard shortcuts" list shows (docs/12 #12).
  useEffect(() => {
    const ids = () => selectedLayers.map((l) => l.id);
    const orderMove = (move: 'forward' | 'backward' | 'front' | 'back') => {
      if (!doc || selectedLayers.length === 0 || isReadOnly) return;
      const patch = stepPatch(doc, ids(), move);
      const words = { forward: 'forward', backward: 'backward', front: 'to the front', back: 'to the back' } as const;
      if (patch) edit(patch, `Moved ${selectedLayers.length === 1 ? selectedLayers[0]?.name : `${selectedLayers.length} layers`} ${words[move]}`);
    };
    const nudgeBy = (e: KeyboardEvent, step: number) => {
      if (selectedLayers.length === 0) return;
      e.preventDefault();
      const byKey: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      const [dx, dy] = byKey[e.key] ?? [0, 0];
      nudgeSelected(dx, dy);
    };
    /** Each shortcut's action; the type makes sure every key in the table has one. */
    const handlers: Record<KeyHandlerId, (e: KeyboardEvent) => void> = {
      'pen-close': () => closePen(),
      'pen-remove-point': (e) => {
        e.preventDefault();
        setPenAnchors((now) => now.slice(0, -1));
      },
      'pen-clear': () => setPenAnchors([]),
      delete: (e) => {
        if (!selectedLayers.some(isDeletable)) return;
        e.preventDefault();
        deleteSelected();
      },
      escape: () => {
        // The first Escape drops an outline; the next one deselects and goes back to Move.
        if (outline) return setOutline(null);
        setArea(null);
        setSelectedIds([]);
        setTool('move');
      },
      nudge: (e) => nudgeBy(e, 1),
      'nudge-10': (e) => nudgeBy(e, 10),
      forward: () => orderMove('forward'),
      backward: () => orderMove('backward'),
      front: () => orderMove('front'),
      back: () => orderMove('back'),
      duplicate: (e) => {
        e.preventDefault();
        duplicateSelected();
      },
      'copy-style': (e) => {
        e.preventDefault();
        copySelectedStyle();
      },
      'paste-style': (e) => {
        e.preventDefault();
        pasteStyleTo(selectedLayers);
      },
      clip: (e) => {
        if (!doc || isReadOnly || selectedLayers.length === 0) return;
        e.preventDefault();
        // Ctrl+Alt+G clips the layer to the one below, or releases it.
        const one = selectedLayers[0];
        if (selectedLayers.length === 1 && one && isPixelLayer(one) && !one.isLocked) {
          const on = !('isClipped' in one && one.isClipped);
          edit([{ op: 'updateLayer', layerId: one.id, changes: { isClipped: on } }], on ? `Clipped ${one.name} to the layer below` : `Released ${one.name} from the layer below`);
        }
      },
      ungroup: (e) => {
        if (!doc || isReadOnly || selectedLayers.length === 0) return;
        e.preventDefault();
        const whole = wholeGroupOf(doc, ids());
        const patch = whole ? ungroupPatch(doc, whole) : leaveGroupPatch(doc, ids());
        if (patch) edit(patch, whole ? `Ungrouped ${doc.groups?.find((g) => g.id === whole)?.name ?? 'the group'}` : `Took ${selectedLayers.length} layers out of their group`);
      },
      group: (e) => {
        if (!doc || isReadOnly || selectedLayers.length === 0) return;
        e.preventDefault();
        groupSelected();
      },
      'select-all': (e) => {
        if (!doc) return;
        e.preventDefault();
        setSelectedIds(doc.layers.filter(isMovable).map((l) => l.id));
      },
      undo: (e) => {
        if (!editor.canUndo || isReadOnly) return;
        e.preventDefault();
        editor.undo();
      },
      redo: (e) => {
        if (!editor.canRedo || isReadOnly) return;
        e.preventDefault();
        editor.redo();
      },
      help: (e) => {
        e.preventDefault();
        openKeyboardShortcuts();
      },
    };
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      const action = matchShortcut(e, { isPenPlacing: tool === 'pen' && penAnchors.length > 0 });
      if (!action) return;
      const toolId = toolOfShortcut(action);
      if (toolId) return setTool(toolId);
      if (!isToolShortcut(action)) handlers[action](e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editor, isReadOnly, selectedLayers, deleteSelected, duplicateSelected, nudgeSelected, doc, edit, tool, penAnchors, outline, closePen, copySelectedStyle, pasteStyleTo, groupSelected]);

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
  const strokeLook: StrokeLook | null =
    tool === 'lasso'
      ? { color: '#E8ECF1', width: 1, opacity: 1, isOutline: true }
      : tool === 'brush'
        ? { color: shapeColor, width: brushSize, opacity: 1, isOutline: false }
        : tool === 'eraser'
          ? { color: '#E040C8', width: eraserSize, opacity: 0.45, isOutline: false }
          : tool === 'retouch'
            ? { color: '#FFFFFF', width: retouchSize, opacity: 0.35, isOutline: false }
            : null;
  // The outline on the canvas: a finished one, or the corners the Pen has placed so far.
  const shownOutline = outline ? { points: outline, isClosed: true } : null;
  const colorField = (label: string) => (
    <label className="flex h-7 items-center gap-1.5 rounded border border-border-strong px-1.5 text-xs text-text-2">
      {label}
      <input type="color" aria-label={label} className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0" value={shapeColor} onChange={(e) => setShapeColor(e.target.value)} />
    </label>
  );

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
            <span className="mx-1 h-4 w-px bg-border" aria-hidden />
            <Button size="sm" variant="outline" onClick={magnifyArea} disabled={!area} title="Chọn layer ảnh rồi khoanh vùng: phần đó hiện to gấp đôi trong một vòng tròn bên cạnh, có mũi tên chỉ vào.">
              Magnify this area
            </Button>
            <select aria-label="Magnifier ring color" className="h-7 rounded border border-border-strong bg-surface-2 px-1.5 text-xs" value={ringColor} onChange={(e) => setRingColor(e.target.value === 'red' ? 'red' : 'white')}>
              <option value="white">White ring</option>
              <option value="red">Red ring</option>
            </select>
            <Button size="sm" variant="outline" onClick={splitPhotos} title="Hai ảnh đặt cạnh nhau, có vạch chia và nhãn Trước / Sau. Chọn hai ảnh ở cột Layers (giữ Shift); không chọn thì dùng hai ảnh thêm sau cùng.">
              Before / after split
            </Button>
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
            {shapeVariant === 'curved' && (
              <label className="flex h-7 items-center gap-1.5 rounded border border-border-strong px-1.5 text-xs text-text-2" title="Nét không đều như vẽ tay bằng bút dạ.">
                <input type="checkbox" className="accent-accent" checked={isHandDrawn} onChange={(e) => setIsHandDrawn(e.target.checked)} />
                Hand-drawn
              </label>
            )}
            {colorField('Shape color')}
            <span className="mx-1 h-4 w-px bg-border" aria-hidden />
            <Button size="sm" variant="outline" aria-pressed={isElementsOpen} onClick={() => setIsElementsOpen((on) => !on)} title="Biểu tượng, emoji và nhãn có sẵn">
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              Elements
            </Button>
          </div>
        )}
        {tool === 'brush' && !isReadOnly && (
          <div className="flex items-center gap-1.5">
            {colorField('Brush color')}
            <SizeField id="brush-size" label="Size" value={brushSize} min={2} max={160} onChange={setBrushSize} />
          </div>
        )}
        {tool === 'eraser' && !isReadOnly && (
          <div className="flex items-center gap-1.5" title="Softness 0 xoá cứng; càng cao thì mép nét xoá càng mờ dần, hợp để hoà ảnh vào nền.">
            <SizeField id="eraser-size" label="Size" value={eraserSize} min={4} max={300} onChange={setEraserSize} />
            <SizeField id="eraser-softness" label="Softness" value={eraserSoftness} min={0} max={100} onChange={setEraserSoftness} />
          </div>
        )}
        {tool === 'retouch' && !isReadOnly && (
          <div className="flex items-center gap-1.5" role="group" aria-label="Retouch">
            <TextButton isActive={retouchMode === 'smooth'} onClick={() => setRetouchMode('smooth')}>
              Smooth
            </TextButton>
            <TextButton isActive={retouchMode === 'clone'} onClick={() => setRetouchMode('clone')}>
              Clone
            </TextButton>
            <span className="mx-1 h-4 w-px bg-border" aria-hidden />
            <SizeField id="retouch-size" label="Size" value={retouchSize} min={8} max={300} onChange={setRetouchSize} />
            {retouchMode === 'smooth' &&
              RETOUCH_STRENGTHS.map((s) => (
                <TextButton key={s.id} isActive={s.id === retouchStrength} onClick={() => setRetouchStrength(s.id)}>
                  {s.label}
                </TextButton>
              ))}
            {retouchMode === 'clone' && (
              <>
                <Button size="sm" variant="outline" aria-pressed={isPickingSource} onClick={() => setIsPickingSource((on) => !on)} title="Bấm nút này rồi bấm vào chỗ ảnh đẹp để lấy mẫu. Cũng làm được bằng Alt + bấm (Option + bấm trên Mac).">
                  Pick source
                </Button>
                <span className="text-xs text-text-2">{cloneSource ? 'Đã có chỗ lấy mẫu' : 'Chưa có chỗ lấy mẫu'}</span>
              </>
            )}
          </div>
        )}
        {(tool === 'lasso' || tool === 'pen') && !isReadOnly && (
          <div className="flex items-center gap-1.5">
            {tool === 'pen' && !outline && (
              <Button size="sm" variant="outline" onClick={closePen} disabled={penAnchors.length < 2} title="Enter">
                Close outline
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => cutToOutline(true)} disabled={!outline} title="Giữ lại phần bên trong đường viền của layer đang chọn (ảnh, chữ, hình hoặc Drawing)">
              Keep inside
            </Button>
            <Button size="sm" variant="outline" onClick={() => cutToOutline(false)} disabled={!outline} title="Xoá phần bên trong đường viền của layer đang chọn (ảnh, chữ, hình hoặc Drawing)">
              Erase inside
            </Button>
            <Button size="sm" variant="outline" onClick={shapeFromOutline} disabled={!outline} title="Tạo một hình tô màu theo đường viền">
              Make a shape
            </Button>
            <RemoveWithAiButton layer={selected} outline={outline} edits={photoEdits} onStarted={() => setOutline(null)} />
            {colorField('Shape color')}
            <Button
              size="sm"
              variant="ghost"
              disabled={!outline && penAnchors.length === 0}
              onClick={() => {
                setOutline(null);
                setPenAnchors([]);
              }}
            >
              Clear
            </Button>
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
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Show the YouTube video length label"
          aria-pressed={showDurationLabel}
          title="Hiện chỗ YouTube đặt nhãn thời lượng video, để bạn không đặt chữ hay mặt người vào đó. Nhãn này không có trong file xuất."
          className={showDurationLabel ? 'text-accent' : undefined}
          onClick={() => setShowDurationLabel((on) => !on)}
        >
          <Clock className="h-3.5 w-3.5" aria-hidden />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Show the history panel"
          aria-pressed={panels.isHistoryOpen}
          title={panels.isNarrow ? 'Bật hoặc tắt khung History. Ở màn hẹp, mở History sẽ thu gọn AI team để canvas đủ rộng.' : 'Bật hoặc tắt khung History bên cạnh canvas.'}
          className={panels.isHistoryOpen ? 'text-accent' : undefined}
          onClick={() => panels.showHistory(!panels.isHistoryOpen)}
        >
          <History className="h-3.5 w-3.5" aria-hidden />
        </Button>
        <KeyboardShortcutsButton />
        <span className="num text-xs text-text-3">1280 × 720</span>
        <span className="h-5 w-px bg-border" aria-hidden />
        {editor.mergingLayerIds.length > 0 ? (
          <StatusDot tone="accent" label="Merging edits" isPulsing />
        ) : editor.status === 'saving' || editor.pendingCount > 0 ? (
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

      {isCopiedNoteOpen && (
        <Banner
          tone="info"
          className="rounded-none border-x-0 border-t-0"
          action={
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                window.localStorage.setItem(copiedNoteKey, 'dismissed');
                setIsCopiedNoteOpen(false);
              }}
            >
              Dismiss
            </Button>
          }
        >
          Thay ảnh và chữ cho tập này. Thiết kế được chép từ một dự án trước, mỗi layer vẫn ghi ai đã làm; bạn kéo ảnh mới vào hoặc chọn ở Add image.
        </Banner>
      )}
      {editor.status === 'offline' && (
        <Banner tone="warning" className="rounded-none border-x-0 border-t-0">
          Mất kết nối khi lưu. {editor.pendingCount} thao tác đang được giữ trong máy và sẽ tự lưu khi có mạng.
        </Banner>
      )}
      {notice && (
        <Banner tone="warning" className="rounded-none border-x-0 border-t-0" action={<Button size="sm" variant="ghost" onClick={() => setNotice(null)}>Dismiss</Button>}>
          {notice}
        </Banner>
      )}
      {placeTarget && (
        <Banner
          tone="info"
          className="rounded-none border-x-0 border-t-0"
          action={
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="outline"
                onClick={placeWithAi}
                disabled={isReadOnly || Boolean(pending) || editor.pendingCount > 0 || placeRun.isPending}
                title={pending ? 'Giữ hoặc bỏ đề xuất trước' : editor.pendingCount > 0 ? 'Đang lưu thao tác của bạn' : undefined}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                Place with AI{priceSuffix(credits, ['layout'])}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPlaceOffer(null)}>
                Dismiss
              </Button>
            </div>
          }
        >
          {placeRun.error
            ? errorMessage(placeRun.error)
            : `Đã thêm ${placeTarget.name}. Layout agent có thể đề xuất chỗ đặt và cỡ cho riêng ảnh này; bạn giữ hoặc bỏ như mọi đề xuất.`}
        </Banner>
      )}
      {psd.progress && (
        <Banner tone="info" className="rounded-none border-x-0 border-t-0">
          {psd.progress.step === 'reading' ? `Đang đọc ${psd.progress.fileName}…` : `Đang lưu layer ảnh ${psd.progress.done + 1} / ${psd.progress.total} của ${psd.progress.fileName}…`}
        </Banner>
      )}
      {psd.report && (
        <Banner tone="info" className="rounded-none border-x-0 border-t-0" action={<Button size="sm" variant="ghost" onClick={psd.clearReport}>Dismiss</Button>}>
          {psd.report}
        </Banner>
      )}
      {psd.error && (
        <Banner tone="danger" className="rounded-none border-x-0 border-t-0" action={<Button size="sm" variant="ghost" onClick={psd.clearError}>Dismiss</Button>}>
          {psd.error}
        </Banner>
      )}
      {(clipboard.uploading > 0 || clipboard.isPasting) && (
        <Banner tone="info" className="rounded-none border-x-0 border-t-0">
          {clipboard.isPasting ? 'Đang dán các layer đã copy…' : `Đang lưu ${clipboard.uploading} ảnh làm ảnh gốc…`}
        </Banner>
      )}
      {clipboard.message && clipboard.uploading === 0 && !clipboard.isPasting && (
        <Banner tone={clipboard.message.tone} className="rounded-none border-x-0 border-t-0" action={<Button size="sm" variant="ghost" onClick={clipboard.clearMessage}>Dismiss</Button>}>
          {clipboard.message.text}
        </Banner>
      )}
      {editor.error && (
        <Banner tone="danger" className="rounded-none border-x-0 border-t-0" action={<Button size="sm" variant="ghost" onClick={editor.clearError}>Dismiss</Button>}>
          {editor.error}
        </Banner>
      )}

      <div className="flex min-h-0 flex-1">
        <ToolBar tool={tool} onTool={setTool} />
        <div
          className="relative flex min-w-0 flex-1 flex-col"
          onDragOver={(e) => {
            if (!isReadOnly && e.dataTransfer.types.includes('Files')) e.preventDefault();
          }}
          onDrop={dropOnCanvas}
        >
          {tool === 'shape' && isElementsOpen && (
            <ElementsPicker isDisabled={isReadOnly || !doc} onPickGlyph={addElement} onPickLabel={addLabel} onClose={() => setIsElementsOpen(false)} />
          )}
          {tool === 'photo' && (
            <PhotoPicker
              bundle={bundle}
              isDisabled={isReadOnly || !doc || Boolean(psd.progress)}
              onPick={(source) => addPhoto(source)}
              onUploaded={(source) => addPhoto(source, true)}
              onOpenPsd={(file) => void psd.open(file)}
              onClose={() => setTool('move')}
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
              selectedIds={selectedIds}
              onSelect={selectFromCanvas}
              onLive={(moves) => setLive(moves ? moves.map((m) => ({ layerId: m.layerId, changes: { transform: m.transform } })) : null)}
              strokeLook={strokeLook}
              onStroke={finishStroke}
              clone={tool === 'retouch' && retouchMode === 'clone' ? { isPicking: isPickingSource, source: cloneSource, offset: cloneOffset, onPick: pickCloneSource } : null}
              outline={shownOutline}
              penAnchors={tool === 'pen' ? penAnchors : []}
              onPenPoint={addPenPoint}
              onPenHandle={pullPenHandle}
              onPenClose={closePen}
              showDurationLabel={showDurationLabel}
              bend={bendHandle}
              area={shownArea}
              onDrag={setDrag}
              onDragEnd={finishDrag}
              onPickColor={pickColor}
              onCommit={commitMoves}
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
              onCompare={() => setIsComparing(true)}
              moreLikeThis={moreLikeThis}
              draftScore={draftScore}
            />
          )}
          {workingDoc && isComparing && (
            <CompareOptions
              projectId={bundle.project.id}
              options={bundle.options}
              selectedId={optionId}
              liveDocument={workingDoc}
              isSelectDisabled={select.isPending || agentState.isWorking || editor.pendingCount > 0}
              onSelect={(id) => id !== optionId && select.mutate(id)}
              onClose={() => setIsComparing(false)}
            />
          )}
        </div>

        <aside className="scrollbar-thin flex w-[300px] shrink-0 flex-col overflow-y-auto border-l border-border bg-surface max-[1439px]:w-[264px]" aria-label="Layers">
          <section className="border-b border-border p-3">
            <h2 className="text-sm font-semibold">Layers</h2>
            <p className="mb-2 text-xs text-text-2">Bấm con mắt để ẩn hoặc hiện một layer. Giữ Shift và bấm để chọn nhiều layer, Ctrl+G để gom thành nhóm.</p>
            {doc ? (
              <LayersPanel
                document={doc}
                names={viewerNames}
                assets={assets}
                selectedIds={selectedIds}
                onSelect={selectLayer}
                onSelectIds={setSelectedIds}
                onEdit={edit}
                onDuplicate={duplicateLayers}
                onDelete={deleteLayers}
                canDelete={isDeletable}
                isReadOnly={isReadOnly}
                openEffectId={openEffect?.effectId ?? null}
                onOpenEffect={(layerId, effectId) => {
                  selectLayer(layerId, false);
                  setOpenEffect({ layerId, effectId });
                }}
                extraMenuItems={(layer) => photoEditMenuItems(layer, pictureSize(layer), photoEdits, bundle.sourceImages, setFaceFormLayerId)}
              />
            ) : (
              <Skeleton className="h-32" />
            )}
          </section>
          {selected && (
            <section className="border-b border-border p-3" aria-label="Selected layer">
              <LayerName key={`name-${selected.id}`} name={selected.name} isDisabled={isReadOnly || selected.isLocked} onRename={(name) => edit([{ op: 'updateLayer', layerId: selected.id, changes: { name } }], `Renamed ${selected.name} to ${name}`)} />
              <p className="mb-2 truncate text-[11px] text-text-2">{provenanceLabel(selected.provenance, viewerNames)}</p>
              {doc && <SelectionActions
                  document={doc}
                  layer={selected}
                  size={assets ? layerBox(selected, assets) : null}
                  onEdit={edit}
                  onDuplicate={duplicateSelected}
                  onCopyStyle={copyStyle(selected) ? copySelectedStyle : null}
                  onPasteStyle={canPasteOn([selected]) ? () => pasteStyleTo([selected]) : null}
                  copiedStyleFrom={copiedStyle?.fromName ?? null}
                  isReadOnly={isReadOnly}
                />}
              <PropertiesPanel key={selected.id} ref={textInput} layer={selected} onEdit={edit} channelId={bundle.project.channelId} onLive={(changes) => setLive(changes ? [{ layerId: selected.id, changes }] : null)}
                onMerge={() => !isReadOnly && editor.mergeEdits(selected.id)}
                isMerging={editor.mergingLayerIds.includes(selected.id)}
                isReadOnly={isReadOnly}
                openEffectId={openEffect?.layerId === selected.id ? openEffect.effectId : null}
                onOpenEffect={(effectId) => setOpenEffect(effectId ? { layerId: selected.id, effectId } : null)}
              />
              {selected.kind === 'image' && (
                <div className="mt-2">
                  <AiEditActions key={`ai-${selected.id}`} layer={selected} size={pictureSize(selected)} edits={photoEdits} sourceImages={bundle.sourceImages} isFaceFormOpen={faceFormLayerId === selected.id} onFaceForm={(isOpen) => setFaceFormLayerId(isOpen ? selected.id : null)} />
                </div>
              )}
              {isDeletable(selected) && (
                <Button size="sm" variant="ghost" className="mt-2" onClick={deleteSelected} disabled={isReadOnly || selected.isLocked} title="Delete">
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  Delete layer
                </Button>
              )}
            </section>
          )}
          {selectedLayers.length > 1 && (
            <section className="border-b border-border p-3" aria-label="Selected layers">
              <h2 className="mb-0.5 text-sm font-semibold">
                <span className="num">{selectedLayers.length}</span> layers selected
              </h2>
              <p className="mb-2 text-xs text-text-2">Kéo trên ảnh hoặc dùng phím mũi tên để di chuyển cả nhóm.</p>
              <MultiSelectionActions
                layers={selectedLayers}
                sizes={new Map(assets ? selectedLayers.map((l) => [l.id, layerBox(l, assets)] as const) : [])}
                onEdit={edit}
                onDuplicate={duplicateSelected}
                onDelete={deleteSelected}
                canDelete={deletable.length > 0}
                onGroup={doc && !wholeGroupOf(doc, selectedIds) ? groupSelected : null}
                onPasteStyle={canPasteOn(selectedLayers) ? () => pasteStyleTo(selectedLayers) : null}
                copiedStyleFrom={copiedStyle?.fromName ?? null}
                isReadOnly={isReadOnly}
              />
            </section>
          )}
        </aside>

        {panels.isHistoryOpen && (
          <HistoryPanel
            events={optionEvents}
            isLoading={events.isLoading}
            error={events.error}
            onRetry={() => void events.refetch()}
            meId={bundle.me.id}
            users={bundle.users}
            onClose={() => panels.showHistory(false)}
          />
        )}

        {!panels.isAiTeamOpen ? (
          <AiTeamRail isWorking={agentState.isWorking} hasProposal={Boolean(pending)} onOpen={() => panels.showAiTeam(true)} />
        ) : doc && editor.version !== null ? (
          <AiTeamPanel projectId={projectId} optionId={option.id} document={doc} version={editor.version} state={agentState.data} isWorking={agentState.isWorking} hasUnsavedEdits={editor.pendingCount > 0} selected={selected} onCollapse={() => panels.showAiTeam(false)} />
        ) : (
          <aside className="w-[348px] shrink-0 border-l border-border bg-surface p-4 max-[1439px]:w-[316px]">
            <Skeleton className="h-64" />
          </aside>
        )}
      </div>
    </div>
  );
}
