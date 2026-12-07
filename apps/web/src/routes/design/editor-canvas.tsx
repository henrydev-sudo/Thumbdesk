import { CANVAS_HEIGHT, CANVAS_WIDTH, penLine, snapToCanvas, type DesignDocument, type Layer, type PenAnchor, type Region, type Transform } from '@thumbdesk/shared';
import type Konva from 'konva';
import { Eye } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Circle, Group, Layer as KonvaLayer, Line, Rect, Stage, Text, Transformer } from 'react-konva';
import type { Assets } from '@/canvas/assets';
import { layerBox, renderDocument } from '@/canvas/render';
import type { DragLine, Point } from './shape-presets';
import { DRAWING_TOOLS, STROKE_TOOLS, type ToolId } from './tools';

export type CropRect = { x: number; y: number; width: number; height: number };

export const MAX_FIT_WIDTH = 720;
const MIN_CROP_WIDTH = 160;
/** How close, in screen pixels, a dragged layer must be to a line to snap to it. */
const SNAP_PIXELS = 6;
const RATIO = CANVAS_WIDTH / CANVAS_HEIGHT;
/** How close, in screen pixels, a Pen click must be to the first point to close the outline. */
const CLOSE_PIXELS = 10;

/**
 * Where YouTube draws the video length over a thumbnail, at the size of a 1280 × 720
 * canvas: on a home-feed thumbnail about 360 wide the label is about 40 × 20 with an
 * 8 pixel margin.
 */
const DURATION_LABEL = { width: 146, height: 68, margin: 28 };

export type LayerMove = { layerId: string; transform: Transform };
/** How the freehand line being drawn looks. Width in design units; an outline is a thin dashed line. */
export type StrokeLook = { color: string; width: number; opacity: number; isOutline: boolean };

export function defaultCrop(): CropRect {
  const width = CANVAS_WIDTH * 0.9;
  return { x: (CANVAS_WIDTH - width) / 2, y: (CANVAS_HEIGHT - width / RATIO) / 2, width, height: width / RATIO };
}

export function isMovable(layer: Layer): boolean {
  return layer.isVisible && !layer.isLocked && layer.kind !== 'adjustment' && layer.kind !== 'group';
}

function isInteractive(layer: Layer, tool: ToolId): boolean {
  if (!isMovable(layer)) return false;
  if (tool === 'text') return layer.kind === 'text';
  return tool === 'move';
}

const CORNER_ANCHORS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
const ALL_ANCHORS = [...CORNER_ANCHORS, 'top-center', 'middle-left', 'middle-right', 'bottom-center'];

const hex = (v: number) => v.toString(16).padStart(2, '0');

/**
 * The editor surface. The design is drawn by the shared Canvas2D renderer; Konva sits on
 * top only for picking, the selection frame with its handles, rotation, the crop frame, the
 * dashed outline of a selected area, the line or outline being drawn and the YouTube length
 * label. Drags, freehand lines, Pen clicks and colour picks are reported to the page, which
 * decides what they change.
 */
export function EditorCanvas({
  document: doc,
  assets,
  tool,
  zoom,
  selectedIds,
  onSelect,
  onLive,
  onCommit,
  crop,
  onCrop,
  onZoom,
  onEditText,
  previewLabel,
  area,
  onDrag,
  onDragEnd,
  onPickColor,
  strokeLook,
  onStroke,
  clone,
  outline,
  penAnchors,
  onPenPoint,
  onPenHandle,
  onPenClose,
  showDurationLabel,
  bend = null,
}: {
  document: DesignDocument;
  assets: Assets;
  tool: ToolId;
  zoom: number;
  selectedIds: string[];
  /** `isAdditive`: Shift was held, so the layer joins or leaves the selection. */
  /** `isDirect`: Ctrl or Cmd was held, so a layer in a group is picked alone. */
  onSelect: (layerId: string | null, isAdditive: boolean, isDirect?: boolean) => void;
  /** Layers moving under the pointer right now (all the selected ones move together), not saved yet. */
  onLive: (moves: LayerMove[] | null) => void;
  onCommit: (moves: LayerMove[], kind: 'move' | 'transform') => void;
  crop: CropRect | null;
  onCrop: (rect: CropRect) => void;
  onZoom: (direction: 1 | -1) => void;
  onEditText: (layerId: string) => void;
  previewLabel: string | null;
  /** Dashed outline to show: the area being selected, or the area of the selected adjustment. */
  area: Region | null;
  /** Select area and Shape tools: the drag so far, then null when the button is released. */
  onDrag: (drag: DragLine | null) => void;
  onDragEnd: (drag: DragLine) => void;
  /** Color picker tool: the colour under the pointer; `isPicked` when the user clicked. */
  onPickColor: (color: string, isPicked: boolean) => void;
  /** Lasso, Brush, Eraser and Retouch: how the line looks while it is drawn. */
  strokeLook: StrokeLook | null;
  /** The finished freehand line as x,y pairs in design units. */
  onStroke: (points: number[]) => void;
  /** Retouch in Clone mode: where the sample comes from, and how to pick it (Alt + click, or a click while picking). */
  clone: { isPicking: boolean; source: Point | null; offset: Point | null; onPick: (point: Point) => void } | null;
  /** A finished Lasso or Pen outline to show. */
  outline: { points: number[]; isClosed: boolean } | null;
  /** The points the Pen has placed so far (empty when the Pen is not in use). */
  penAnchors: readonly PenAnchor[];
  onPenPoint: (point: Point) => void;
  /** The pointer while the button is held after placing a point: pulls out that point's handle. */
  onPenHandle: (point: Point) => void;
  onPenClose: () => void;
  showDurationLabel: boolean;
  /** The middle handle of the selected curved arrow: dragging it bends the arrow. `isDone` on release. */
  bend?: { point: Point; onBend: (point: Point, isDone: boolean) => void } | null;
}) {
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const transformer = useRef<Konva.Transformer>(null);
  const grabbed = useRef<string | null>(null);
  const cropTransformer = useRef<Konva.Transformer>(null);
  const cropNode = useRef<Konva.Rect>(null);
  const stage = useRef<Konva.Stage>(null);
  const [fit, setFit] = useState(MAX_FIT_WIDTH);
  /** Lines the dragged layer is snapped to, in design units. */
  const [guides, setGuides] = useState<{ x: number | null; y: number | null } | null>(null);
  const dragging = useRef<DragLine | null>(null);
  const dragHandlers = useRef({ onDrag, onDragEnd, onStroke });
  dragHandlers.current = { onDrag, onDragEnd, onStroke };
  /** Pen: true while the button is held after placing a point. */
  const pulling = useRef(false);
  /** The freehand line being drawn, in design units. */
  const stroking = useRef<number[] | null>(null);
  const [stroke, setStroke] = useState<number[] | null>(null);
  /** Pen: the pointer, for the line from the last point to it. */
  const [hover, setHover] = useState<Point | null>(null);
  /** Where the selected layers were when a drag started. */
  const moveStart = useRef<Map<string, Transform>>(new Map());

  useLayoutEffect(() => {
    const el = container.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth - 48;
      const h = el.clientHeight - 48;
      setFit(Math.max(240, Math.min(MAX_FIT_WIDTH, w, h * RATIO)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const width = Math.round(fit * zoom);
  const height = Math.round(width / RATIO);
  const scale = width / CANVAS_WIDTH;
  const isPreview = previewLabel !== null;

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = Math.round(width * dpr);
    el.height = Math.round(height * dpr);
    const ctx = el.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    renderDocument(ctx, doc, assets, { scale: scale * dpr, background: '#000000' });
  }, [doc, assets, width, height, scale]);

  const selectedId = selectedIds.length === 1 ? (selectedIds[0] ?? null) : null;
  const selected = selectedId ? doc.layers.find((l) => l.id === selectedId) : undefined;
  const showFrame = Boolean(selected && !isPreview && tool !== 'crop' && selected.isVisible && selected.kind !== 'adjustment' && selected.kind !== 'group');
  // Several selected layers resize and turn together, as one box, with the Move tool.
  const groupIds = selectedIds.length > 1 && !isPreview && tool === 'move' ? doc.layers.filter((l) => selectedIds.includes(l.id) && isMovable(l)).map((l) => l.id) : [];
  const isGroup = groupIds.length > 1;
  const canTransform = isGroup || Boolean(showFrame && selected && !selected.isLocked && (tool === 'move' || (tool === 'text' && selected.kind === 'text')));

  useEffect(() => {
    const tr = transformer.current;
    if (!tr) return;
    // Matched by a function: layer ids are UUIDs that start with a digit, which a '#id' selector never matches.
    const ids = isGroup ? groupIds : showFrame && selectedId ? [selectedId] : [];
    const nodes = ids.flatMap((id) => stage.current?.findOne((n: Konva.Node) => n.id() === id) ?? []);
    tr.nodes(nodes);
    tr.getLayer()?.batchDraw();
  }, [showFrame, selectedId, isGroup, groupIds.join(','), doc, width]);

  useEffect(() => {
    const tr = cropTransformer.current;
    if (!tr) return;
    tr.nodes(tool === 'crop' && cropNode.current ? [cropNode.current] : []);
    tr.getLayer()?.batchDraw();
  }, [tool, crop]);

  // A drag ends wherever the button is released, also outside the canvas.
  useEffect(() => {
    const finish = () => {
      pulling.current = false;
      const line = stroking.current;
      if (line) {
        stroking.current = null;
        setStroke(null);
        dragHandlers.current.onStroke(line);
      }
      const drag = dragging.current;
      if (!drag) return;
      dragging.current = null;
      dragHandlers.current.onDragEnd(drag);
      dragHandlers.current.onDrag(null);
    };
    window.addEventListener('mouseup', finish);
    return () => window.removeEventListener('mouseup', finish);
  }, []);

  /** The pointer in design units, kept on the canvas. */
  const pointer = (): Point | null => {
    const p = stage.current?.getPointerPosition();
    if (!p) return null;
    return { x: Math.min(CANVAS_WIDTH, Math.max(0, p.x / scale)), y: Math.min(CANVAS_HEIGHT, Math.max(0, p.y / scale)) };
  };

  /** The colour of the drawn design under the pointer. The selection frame is not part of it. */
  const sample = (): string | null => {
    const el = canvas.current;
    const p = stage.current?.getPointerPosition();
    const ctx = el?.getContext('2d', { willReadFrequently: true });
    if (!el || !p || !ctx || width === 0) return null;
    const ratio = el.width / width;
    const x = Math.min(el.width - 1, Math.max(0, Math.floor(p.x * ratio)));
    const y = Math.min(el.height - 1, Math.max(0, Math.floor(p.y * ratio)));
    const [r = 0, g = 0, b = 0] = ctx.getImageData(x, y, 1, 1).data;
    return `#${hex(r)}${hex(g)}${hex(b)}`;
  };

  const isDrawingTool = DRAWING_TOOLS.includes(tool);
  const isStrokeTool = STROKE_TOOLS.includes(tool);
  const isShape = selected?.kind === 'shape';
  const isPenOpen = tool === 'pen' && penAnchors.length > 0;
  const firstAnchor = penAnchors[0];
  const lastAnchor = penAnchors.at(-1);
  // The line so far, and on to the pointer as if it were the next corner.
  const penPreview = isPenOpen ? penLine(hover && !pulling.current ? [...penAnchors, { ...hover, hx: 0, hy: 0 }] : penAnchors, false) : null;

  useEffect(() => {
    if (tool !== 'pen') setHover(null);
  }, [tool]);

  const readTransform = (node: Konva.Node): Transform => ({ x: node.x(), y: node.y(), scaleX: node.scaleX(), scaleY: node.scaleY(), rotation: node.rotation() });

  /** Puts the layers dragged along with the grabbed one exactly where the moves say, snapping included. */
  const placeOthers = (moves: LayerMove[], grabbedId: string) => {
    for (const move of moves) {
      if (move.layerId === grabbedId) continue;
      stage.current?.findOne((n: Konva.Node) => n.id() === move.layerId)?.position({ x: move.transform.x, y: move.transform.y });
    }
  };

  /** Every layer in the transform box, where it is now. */
  const transformedMoves = (): LayerMove[] => (transformer.current?.nodes() ?? []).map((node) => ({ layerId: node.id(), transform: readTransform(node) }));

  /** The dragged layer at its new place, and the other selected layers moved by the same amount. */
  const movesWith = (layerId: string, now: Transform): LayerMove[] => {
    const from = moveStart.current.get(layerId);
    if (!from) return [{ layerId, transform: now }];
    const dx = now.x - from.x;
    const dy = now.y - from.y;
    return [...moveStart.current].map(([id, start]) => (id === layerId ? { layerId: id, transform: now } : { layerId: id, transform: { ...start, x: start.x + dx, y: start.y + dy } }));
  };

  // Interactive boxes, bottom layer first so the top layer wins the click.
  const boxes = [...doc.layers].reverse().filter((l) => l.kind !== 'adjustment' && l.kind !== 'group' && l.isVisible);

  return (
    <div ref={container} className="scrollbar-thin relative flex min-h-0 flex-1 overflow-auto bg-canvas-ground">
      <div className="m-auto p-6">
        <div className="relative" style={{ width, height }}>
          <canvas ref={canvas} style={{ width, height }} className="absolute inset-0 block" aria-label="Design canvas, 1280 by 720" role="img" />
          <Stage
            ref={stage}
            width={width}
            height={height}
            scaleX={scale}
            scaleY={scale}
            className="absolute inset-0"
            style={{ cursor: tool === 'zoom' ? 'zoom-in' : isDrawingTool || isStrokeTool || tool === 'pen' || tool === 'picker' ? 'crosshair' : undefined }}
            onMouseDown={(e) => {
              if (tool === 'zoom') {
                onZoom(e.evt.altKey ? -1 : 1);
                return;
              }
              if (isDrawingTool) {
                const p = pointer();
                if (!p || e.evt.button !== 0) return;
                dragging.current = { from: p, to: p, isConstrained: e.evt.shiftKey };
                onDrag(dragging.current);
                return;
              }
              if (isStrokeTool) {
                const p = pointer();
                if (!p || e.evt.button !== 0) return;
                if (clone && (clone.isPicking || e.evt.altKey)) {
                  clone.onPick(p);
                  return;
                }
                stroking.current = [p.x, p.y];
                setStroke(stroking.current);
                return;
              }
              if (tool === 'pen') {
                const p = pointer();
                if (!p || e.evt.button !== 0) return;
                const canClose = penAnchors.length >= 3 || (penAnchors.length === 2 && penAnchors.some((a) => a.hx || a.hy));
                if (firstAnchor && canClose && Math.hypot(p.x - firstAnchor.x, p.y - firstAnchor.y) <= CLOSE_PIXELS / scale) onPenClose();
                else {
                  onPenPoint(p);
                  pulling.current = true;
                }
                return;
              }
              if (tool === 'picker') {
                const color = sample();
                if (color) onPickColor(color, true);
                return;
              }
              if (e.target === e.target.getStage() && tool !== 'crop' && !e.evt.shiftKey) onSelect(null, false);
            }}
            onDblClick={() => {
              // Konva also calls two quick clicks in different places a double click; only one on the last point closes the outline.
              const p = pointer();
              if (tool === 'pen' && p && lastAnchor && Math.hypot(p.x - lastAnchor.x, p.y - lastAnchor.y) <= CLOSE_PIXELS / scale) onPenClose();
            }}
            onMouseMove={(e) => {
              if (stroking.current) {
                const p = pointer();
                const line = stroking.current;
                // A new point once the pointer has moved about a screen pixel.
                if (!p || Math.hypot(p.x - (line.at(-2) ?? 0), p.y - (line.at(-1) ?? 0)) < 1 / scale) return;
                stroking.current = [...line, p.x, p.y];
                setStroke(stroking.current);
              } else if (dragging.current) {
                const p = pointer();
                if (!p) return;
                dragging.current = { ...dragging.current, to: p, isConstrained: e.evt.shiftKey };
                onDrag(dragging.current);
              } else if (tool === 'pen' && pulling.current) {
                const p = pointer();
                if (p) onPenHandle(p);
              } else if (isPenOpen || clone) {
                setHover(pointer());
              } else if (tool === 'picker') {
                const color = sample();
                if (color) onPickColor(color, false);
              }
            }}
          >
            <KonvaLayer listening={!isPreview}>
              {boxes.map((layer) => {
                const box = layerBox(layer, assets);
                const interactive = isInteractive(layer, tool);
                const t = layer.transform;
                return (
                  <Rect
                    key={layer.id}
                    id={layer.id}
                    x={t.x}
                    y={t.y}
                    width={box.width}
                    height={box.height}
                    scaleX={t.scaleX}
                    scaleY={t.scaleY}
                    rotation={t.rotation}
                    fill="rgba(0,0,0,0)"
                    listening={interactive}
                    draggable={interactive && selectedIds.includes(layer.id)}
                    onMouseDown={(e) => {
                      // A click on a layer that is already one of several selected keeps them all, so they can be dragged together.
                      grabbed.current = layer.id;
                      // Ctrl or Cmd picks one layer out of its group; a plain click picks the whole group.
                      const isDirect = e.evt.ctrlKey || e.evt.metaKey;
                      if (e.evt.shiftKey) onSelect(layer.id, true);
                      else if (!selectedIds.includes(layer.id) || (isDirect && selectedIds.length > 1)) onSelect(layer.id, false, isDirect);
                    }}
                    onDblClick={() => layer.kind === 'text' && onEditText(layer.id)}
                    // With several layers in the transform box, Konva drags the others along; only the grabbed one reports.
                    onDragStart={() => {
                      if (grabbed.current !== layer.id) return;
                      moveStart.current = new Map(doc.layers.filter((l) => selectedIds.includes(l.id) && isMovable(l)).map((l) => [l.id, l.transform]));
                    }}
                    onDragMove={(e) => {
                      if (grabbed.current !== layer.id) return;
                      // The layer snaps to the canvas edges and centre lines; Ctrl or Cmd moves it freely.
                      if (e.evt.ctrlKey || e.evt.metaKey) {
                        setGuides(null);
                      } else {
                        const snap = snapToCanvas(readTransform(e.target), box, SNAP_PIXELS / scale);
                        e.target.position({ x: snap.x, y: snap.y });
                        setGuides(snap.guideX === null && snap.guideY === null ? null : { x: snap.guideX, y: snap.guideY });
                      }
                      const moves = movesWith(layer.id, readTransform(e.target));
                      placeOthers(moves, layer.id);
                      onLive(moves);
                    }}
                    onDragEnd={(e) => {
                      if (grabbed.current !== layer.id) return;
                      setGuides(null);
                      const moves = movesWith(layer.id, readTransform(e.target));
                      placeOthers(moves, layer.id);
                      onCommit(moves, 'move');
                    }}
                  />
                );
              })}
              <Transformer
                ref={transformer}
                keepRatio={isGroup || !isShape}
                enabledAnchors={canTransform ? (isShape && !isGroup ? ALL_ANCHORS : CORNER_ANCHORS) : []}
                rotateEnabled={canTransform}
                borderStroke="#E040C8"
                borderStrokeWidth={1.5}
                anchorStroke="#E040C8"
                anchorFill="#0F1419"
                anchorSize={10}
                anchorCornerRadius={2}
                rotateAnchorOffset={24}
                ignoreStroke
                flipEnabled={false}
                boundBoxFunc={(oldBox, newBox) => (Math.abs(newBox.width) < 8 || Math.abs(newBox.height) < 8 ? oldBox : newBox)}
                // Every layer in the box is reported at once, so a group change is one history step.
                onTransform={() => onLive(transformedMoves())}
                onTransformEnd={() => onCommit(transformedMoves(), 'transform')}
              />
              {bend && !isPreview && (
                <Circle
                  x={bend.point.x}
                  y={bend.point.y}
                  radius={7 / scale}
                  fill="#0F1419"
                  stroke="#E040C8"
                  strokeWidth={2 / scale}
                  draggable
                  name="bend-handle"
                  onMouseEnter={(e) => {
                    const box = e.target.getStage()?.container();
                    if (box) box.style.cursor = 'grab';
                  }}
                  onMouseLeave={(e) => {
                    const box = e.target.getStage()?.container();
                    if (box) box.style.cursor = '';
                  }}
                  onDragMove={(e) => bend.onBend({ x: e.target.x(), y: e.target.y() }, false)}
                  onDragEnd={(e) => bend.onBend({ x: e.target.x(), y: e.target.y() }, true)}
                />
              )}
            </KonvaLayer>
            {selectedIds.length > 1 && !isPreview && tool !== 'crop' && (
              <KonvaLayer listening={false}>
                {boxes
                  .filter((layer) => selectedIds.includes(layer.id))
                  .map((layer) => {
                    const box = layerBox(layer, assets);
                    const t = layer.transform;
                    return <Rect key={layer.id} x={t.x} y={t.y} width={box.width} height={box.height} scaleX={t.scaleX} scaleY={t.scaleY} rotation={t.rotation} stroke="#E040C8" strokeWidth={1.5} strokeScaleEnabled={false} />;
                  })}
              </KonvaLayer>
            )}
            {showDurationLabel && (
              <KonvaLayer listening={false}>
                <Group x={CANVAS_WIDTH - DURATION_LABEL.margin - DURATION_LABEL.width} y={CANVAS_HEIGHT - DURATION_LABEL.margin - DURATION_LABEL.height}>
                  <Rect width={DURATION_LABEL.width} height={DURATION_LABEL.height} cornerRadius={14} fill="rgba(0,0,0,0.8)" />
                  <Text width={DURATION_LABEL.width} height={DURATION_LABEL.height} align="center" verticalAlign="middle" text="12:34" fontSize={42} fontStyle="500" fontFamily="Inter, Arial, sans-serif" fill="#FFFFFF" />
                </Group>
              </KonvaLayer>
            )}
            {stroke && strokeLook && (
              <KonvaLayer listening={false}>
                {strokeLook.isOutline ? (
                  <>
                    <Line points={stroke} stroke="rgba(15,20,25,0.85)" strokeWidth={3 / scale} lineJoin="round" />
                    <Line points={stroke} stroke="#E8ECF1" strokeWidth={1 / scale} dash={[6 / scale, 4 / scale]} lineJoin="round" />
                  </>
                ) : (
                  // A single point is drawn as a dot: a line needs two points.
                  <Line points={stroke.length === 2 ? [...stroke, (stroke[0] ?? 0) + 0.1, stroke[1] ?? 0] : stroke} stroke={strokeLook.color} strokeWidth={strokeLook.width} opacity={strokeLook.opacity} lineCap="round" lineJoin="round" />
                )}
              </KonvaLayer>
            )}
            {outline && outline.points.length >= 2 && tool !== 'crop' && (
              <KonvaLayer listening={false}>
                <Line points={outline.points} closed={outline.isClosed} stroke="rgba(15,20,25,0.85)" strokeWidth={3 / scale} lineJoin="round" />
                <Line points={outline.points} closed={outline.isClosed} stroke="#E8ECF1" strokeWidth={1 / scale} dash={[6 / scale, 4 / scale]} lineJoin="round" fill={outline.isClosed ? 'rgba(224,64,200,0.12)' : undefined} />
              </KonvaLayer>
            )}
            {clone && (clone.offset || clone.source) && (() => {
              // Where the sample comes from: the picked spot, then the same distance from the brush.
              // Before the first line ends, the distance is from where that line started to the picked spot.
              const offset = clone.offset ?? (stroke && clone.source ? { x: clone.source.x - (stroke[0] ?? 0), y: clone.source.y - (stroke[1] ?? 0) } : null);
              const at = stroke && offset ? { x: (stroke.at(-2) ?? 0) + offset.x, y: (stroke.at(-1) ?? 0) + offset.y } : offset && hover ? { x: hover.x + offset.x, y: hover.y + offset.y } : clone.source;
              if (!at) return null;
              const r = 9 / scale;
              return (
                <KonvaLayer listening={false}>
                  <Circle x={at.x} y={at.y} radius={r} stroke="rgba(15,20,25,0.85)" strokeWidth={3 / scale} />
                  <Circle x={at.x} y={at.y} radius={r} stroke="#E040C8" strokeWidth={1.5 / scale} />
                  <Line points={[at.x - r * 1.6, at.y, at.x + r * 1.6, at.y]} stroke="#E040C8" strokeWidth={1 / scale} />
                  <Line points={[at.x, at.y - r * 1.6, at.x, at.y + r * 1.6]} stroke="#E040C8" strokeWidth={1 / scale} />
                </KonvaLayer>
              );
            })()}
            {penPreview && (
              <KonvaLayer listening={false}>
                <Line points={penPreview} stroke="rgba(15,20,25,0.85)" strokeWidth={3 / scale} lineJoin="round" />
                <Line points={penPreview} stroke="#E8ECF1" strokeWidth={1 / scale} dash={[6 / scale, 4 / scale]} lineJoin="round" />
                {/* The handle of the last point, both ways, while it shapes the curve. */}
                {lastAnchor && (lastAnchor.hx || lastAnchor.hy) ? (
                  <>
                    <Line points={[lastAnchor.x - lastAnchor.hx, lastAnchor.y - lastAnchor.hy, lastAnchor.x + lastAnchor.hx, lastAnchor.y + lastAnchor.hy]} stroke="#E040C8" strokeWidth={1 / scale} />
                    <Circle x={lastAnchor.x + lastAnchor.hx} y={lastAnchor.y + lastAnchor.hy} radius={3 / scale} fill="#E040C8" />
                    <Circle x={lastAnchor.x - lastAnchor.hx} y={lastAnchor.y - lastAnchor.hy} radius={3 / scale} fill="#E040C8" />
                  </>
                ) : null}
                {penAnchors.map((a, i) => (
                  <Circle key={i} x={a.x} y={a.y} radius={(i === 0 && penAnchors.length >= 3 ? 6 : 4) / scale} fill={i === 0 ? '#E040C8' : '#0F1419'} stroke="#E8ECF1" strokeWidth={1 / scale} />
                ))}
              </KonvaLayer>
            )}
            {guides && (
              <KonvaLayer listening={false}>
                {guides.x !== null && <Line points={[guides.x, 0, guides.x, CANVAS_HEIGHT]} stroke="#E040C8" strokeWidth={1 / scale} />}
                {guides.y !== null && <Line points={[0, guides.y, CANVAS_WIDTH, guides.y]} stroke="#E040C8" strokeWidth={1 / scale} />}
              </KonvaLayer>
            )}
            {area && tool !== 'crop' && (
              <KonvaLayer listening={false}>
                <Rect x={area.x} y={area.y} width={area.width} height={area.height} stroke="rgba(15,20,25,0.85)" strokeWidth={3 / scale} />
                <Rect x={area.x} y={area.y} width={area.width} height={area.height} stroke="#E8ECF1" strokeWidth={1 / scale} dash={[6 / scale, 4 / scale]} />
              </KonvaLayer>
            )}
            {tool === 'crop' && crop && (
              <KonvaLayer>
                <Rect x={0} y={0} width={CANVAS_WIDTH} height={crop.y} fill="rgba(0,0,0,0.55)" listening={false} />
                <Rect x={0} y={crop.y + crop.height} width={CANVAS_WIDTH} height={CANVAS_HEIGHT - crop.y - crop.height} fill="rgba(0,0,0,0.55)" listening={false} />
                <Rect x={0} y={crop.y} width={crop.x} height={crop.height} fill="rgba(0,0,0,0.55)" listening={false} />
                <Rect x={crop.x + crop.width} y={crop.y} width={CANVAS_WIDTH - crop.x - crop.width} height={crop.height} fill="rgba(0,0,0,0.55)" listening={false} />
                <Rect
                  ref={cropNode}
                  x={crop.x}
                  y={crop.y}
                  width={crop.width}
                  height={crop.height}
                  fill="rgba(0,0,0,0)"
                  stroke="#E8ECF1"
                  strokeWidth={1 / scale}
                  dash={[6 / scale, 4 / scale]}
                  draggable
                  dragBoundFunc={(pos) => ({
                    x: Math.min(Math.max(0, pos.x), (CANVAS_WIDTH - crop.width) * scale),
                    y: Math.min(Math.max(0, pos.y), (CANVAS_HEIGHT - crop.height) * scale),
                  })}
                  onDragEnd={(e) => onCrop({ ...crop, x: e.target.x(), y: e.target.y() })}
                  onTransformEnd={(e) => {
                    const node = e.target;
                    const w = Math.max(MIN_CROP_WIDTH, node.width() * node.scaleX());
                    node.scaleX(1);
                    node.scaleY(1);
                    onCrop({ x: Math.max(0, node.x()), y: Math.max(0, node.y()), width: Math.min(w, CANVAS_WIDTH), height: Math.min(w, CANVAS_WIDTH) / RATIO });
                  }}
                />
                <Transformer
                  ref={cropTransformer}
                  keepRatio
                  rotateEnabled={false}
                  enabledAnchors={['top-left', 'top-right', 'bottom-left', 'bottom-right']}
                  borderEnabled={false}
                  anchorStroke="#E8ECF1"
                  anchorFill="#0F1419"
                  anchorSize={10}
                  flipEnabled={false}
                  boundBoxFunc={(oldBox, newBox) => {
                    const inside = newBox.x >= -0.5 && newBox.y >= -0.5 && newBox.x + newBox.width <= width + 0.5 && newBox.y + newBox.height <= height + 0.5;
                    return inside && newBox.width >= MIN_CROP_WIDTH * scale ? newBox : oldBox;
                  }}
                />
              </KonvaLayer>
            )}
          </Stage>
          {previewLabel && (
            <div className="pointer-events-none absolute inset-0 rounded-sm ring-2 ring-inset ring-accent">
              <span className="absolute left-2 top-2 inline-flex items-center gap-1.5 rounded bg-bg/90 px-2 py-1 text-xs text-text">
                <Eye className="h-3.5 w-3.5 text-accent" aria-hidden />
                {previewLabel}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
