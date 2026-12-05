import { CANVAS_HEIGHT, CANVAS_WIDTH, snapToCanvas, type DesignDocument, type Layer, type Region, type Transform } from '@thumbdesk/shared';
import type Konva from 'konva';
import { Eye } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Layer as KonvaLayer, Line, Rect, Stage, Transformer } from 'react-konva';
import type { Assets } from '@/canvas/assets';
import { layerBox, renderDocument } from '@/canvas/render';
import type { DragLine, Point } from './shape-presets';
import { DRAWING_TOOLS, type ToolId } from './tools';

export type CropRect = { x: number; y: number; width: number; height: number };

export const MAX_FIT_WIDTH = 720;
const MIN_CROP_WIDTH = 160;
/** How close, in screen pixels, a dragged layer must be to a line to snap to it. */
const SNAP_PIXELS = 6;
const RATIO = CANVAS_WIDTH / CANVAS_HEIGHT;

export function defaultCrop(): CropRect {
  const width = CANVAS_WIDTH * 0.9;
  return { x: (CANVAS_WIDTH - width) / 2, y: (CANVAS_HEIGHT - width / RATIO) / 2, width, height: width / RATIO };
}

function isInteractive(layer: Layer, tool: ToolId): boolean {
  if (!layer.isVisible || layer.isLocked || layer.kind === 'adjustment' || layer.kind === 'group') return false;
  if (tool === 'text') return layer.kind === 'text';
  return tool === 'move';
}

const CORNER_ANCHORS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
const ALL_ANCHORS = [...CORNER_ANCHORS, 'top-center', 'middle-left', 'middle-right', 'bottom-center'];

const hex = (v: number) => v.toString(16).padStart(2, '0');

/**
 * The editor surface. The design is drawn by the shared Canvas2D renderer; Konva sits on
 * top only for picking, the selection frame with its handles, rotation, the crop frame and
 * the dashed outline of a selected area. Drags of the drawing tools and colour picks are
 * reported to the page, which decides what they change.
 */
export function EditorCanvas({
  document: doc,
  assets,
  tool,
  zoom,
  selectedId,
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
}: {
  document: DesignDocument;
  assets: Assets;
  tool: ToolId;
  zoom: number;
  selectedId: string | null;
  onSelect: (layerId: string | null) => void;
  onLive: (live: { layerId: string; transform: Transform } | null) => void;
  onCommit: (layerId: string, transform: Transform, kind: 'move' | 'transform') => void;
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
}) {
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const transformer = useRef<Konva.Transformer>(null);
  const cropTransformer = useRef<Konva.Transformer>(null);
  const cropNode = useRef<Konva.Rect>(null);
  const stage = useRef<Konva.Stage>(null);
  const [fit, setFit] = useState(MAX_FIT_WIDTH);
  /** Lines the dragged layer is snapped to, in design units. */
  const [guides, setGuides] = useState<{ x: number | null; y: number | null } | null>(null);
  const dragging = useRef<DragLine | null>(null);
  const dragHandlers = useRef({ onDrag, onDragEnd });
  dragHandlers.current = { onDrag, onDragEnd };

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

  const selected = selectedId ? doc.layers.find((l) => l.id === selectedId) : undefined;
  const showFrame = Boolean(selected && !isPreview && tool !== 'crop' && selected.isVisible && selected.kind !== 'adjustment' && selected.kind !== 'group');
  const canTransform = Boolean(showFrame && selected && !selected.isLocked && (tool === 'move' || (tool === 'text' && selected.kind === 'text')));

  useEffect(() => {
    const tr = transformer.current;
    if (!tr) return;
    // Matched by a function: layer ids are UUIDs that start with a digit, which a '#id' selector never matches.
    const node = showFrame && selectedId ? stage.current?.findOne((n: Konva.Node) => n.id() === selectedId) : undefined;
    tr.nodes(node ? [node] : []);
    tr.getLayer()?.batchDraw();
  }, [showFrame, selectedId, doc, width]);

  useEffect(() => {
    const tr = cropTransformer.current;
    if (!tr) return;
    tr.nodes(tool === 'crop' && cropNode.current ? [cropNode.current] : []);
    tr.getLayer()?.batchDraw();
  }, [tool, crop]);

  // A drag ends wherever the button is released, also outside the canvas.
  useEffect(() => {
    const finish = () => {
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
  const isShape = selected?.kind === 'shape';

  const readTransform = (node: Konva.Node): Transform => ({ x: node.x(), y: node.y(), scaleX: node.scaleX(), scaleY: node.scaleY(), rotation: node.rotation() });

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
            style={{ cursor: tool === 'zoom' ? 'zoom-in' : isDrawingTool || tool === 'picker' ? 'crosshair' : undefined }}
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
              if (tool === 'picker') {
                const color = sample();
                if (color) onPickColor(color, true);
                return;
              }
              if (e.target === e.target.getStage() && tool !== 'crop') onSelect(null);
            }}
            onMouseMove={(e) => {
              if (dragging.current) {
                const p = pointer();
                if (!p) return;
                dragging.current = { ...dragging.current, to: p, isConstrained: e.evt.shiftKey };
                onDrag(dragging.current);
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
                    draggable={interactive && layer.id === selectedId}
                    onMouseDown={() => onSelect(layer.id)}
                    onDblClick={() => layer.kind === 'text' && onEditText(layer.id)}
                    onDragMove={(e) => {
                      // The layer snaps to the canvas edges and centre lines; Ctrl or Cmd moves it freely.
                      if (e.evt.ctrlKey || e.evt.metaKey) {
                        setGuides(null);
                      } else {
                        const snap = snapToCanvas(readTransform(e.target), box, SNAP_PIXELS / scale);
                        e.target.position({ x: snap.x, y: snap.y });
                        setGuides(snap.guideX === null && snap.guideY === null ? null : { x: snap.guideX, y: snap.guideY });
                      }
                      onLive({ layerId: layer.id, transform: readTransform(e.target) });
                    }}
                    onDragEnd={(e) => {
                      setGuides(null);
                      onCommit(layer.id, readTransform(e.target), 'move');
                    }}
                    onTransform={(e) => onLive({ layerId: layer.id, transform: readTransform(e.target) })}
                    onTransformEnd={(e) => onCommit(layer.id, readTransform(e.target), 'transform')}
                  />
                );
              })}
              <Transformer
                ref={transformer}
                keepRatio={!isShape}
                enabledAnchors={canTransform ? (isShape ? ALL_ANCHORS : CORNER_ANCHORS) : []}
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
              />
            </KonvaLayer>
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
