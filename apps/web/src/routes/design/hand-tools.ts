import {
  localPerCanvasUnit,
  MAX_MARKS_PER_LAYER,
  normalizePaint,
  outlineToPolygon,
  pointsBounds,
  pointsToCut,
  pointsToLocal,
  simplifyPoints,
  uuidv7,
  widthToCut,
  type DocumentPatch,
  type Layer,
  type PaintLayer,
  type ShapeLayer,
} from '@thumbdesk/shared';

/**
 * What the freehand tools (Brush, Eraser, Retouch) and the outline tools (Lasso, Pen) change.
 * Every result is one patch with one history line, a sentence telling the user what to do
 * first, or a layer that is full: its marks are merged into a new picture on the server and
 * the tool then runs again on the merged layer. The marks are stored on the layer in the
 * layer's own units; photo files are never changed (CLAUDE.md trust rule 1).
 */
export type HandResult = { patch: DocumentPatch; summary: string; selectId?: string } | { notice: string } | { needsMerge: string };

export type RetouchStrength = 'soft' | 'medium' | 'strong';
export const RETOUCH_STRENGTHS: ReadonlyArray<{ id: RetouchStrength; label: string }> = [
  { id: 'soft', label: 'Soft' },
  { id: 'medium', label: 'Medium' },
  { id: 'strong', label: 'Strong' },
];
/** Softening radius in design units. */
const RETOUCH_BLUR: Record<RetouchStrength, number> = { soft: 3, medium: 6, strong: 12 };

/** Canvas units a hand-drawn line may stray from what the user drew when it is simplified. */
const LINE_TOLERANCE = 0.8;
const OUTLINE_TOLERANCE = 1.5;
/** An outline smaller than this on both sides is a stray click. */
const MIN_OUTLINE = 8;

const BASE = { isVisible: true, isLocked: false, opacity: 1, provenance: { origin: 'user' as const } };
const round1 = (v: number) => Math.round(v * 10) / 10;

function blocked(layer: Layer): string | null {
  if (layer.isLocked) return 'Layer đang khoá. Bạn mở khoá ở cột Layers rồi làm lại.';
  if (!layer.isVisible) return 'Layer đang ẩn. Bạn bật con mắt ở cột Layers rồi làm lại.';
  return null;
}

function canPaintOn(layer: Layer | undefined): layer is PaintLayer {
  return Boolean(layer && layer.kind === 'paint' && !layer.isLocked && layer.isVisible && layer.strokes.length < MAX_MARKS_PER_LAYER);
}

/** A brush line: added to the selected Drawing layer, or the first line of a new one. */
export function brushStroke(target: Layer | undefined, raw: readonly number[], color: string, size: number): HandResult {
  const line = simplifyPoints(raw, LINE_TOLERANCE);
  if (canPaintOn(target)) {
    const stroke = { points: pointsToLocal(target.transform, line), width: round1(size * localPerCanvasUnit(target.transform)), color, isEraser: false };
    const next = normalizePaint(target.transform, [...target.strokes, stroke], target.cuts);
    return { patch: [{ op: 'updateLayer', layerId: target.id, changes: next }], summary: `Painted on ${target.name}` };
  }
  const id = uuidv7();
  const first = normalizePaint({ x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }, [{ points: line, width: size, color, isEraser: false }]);
  const layer: PaintLayer = { ...BASE, id, kind: 'paint', name: 'Drawing', ...first };
  return { patch: [{ op: 'addLayer', layer, index: 0 }], summary: 'Drew with the brush', selectId: id };
}

/** Layers the Eraser, Lasso and Pen can cut: photos, text, shapes and brush drawings. */
type CuttableLayer = Extract<Layer, { kind: 'image' | 'text' | 'shape' | 'paint' }>;
function isCuttable(layer: Layer | undefined): layer is CuttableLayer {
  return Boolean(layer && (layer.kind === 'image' || layer.kind === 'text' || layer.kind === 'shape' || layer.kind === 'paint'));
}

/**
 * A layer at its mark limit. Photos and drawings have their marks merged into a new picture
 * and the work goes on; text and shapes would stop being editable, so the user decides.
 */
function whenFull(target: CuttableLayer): HandResult {
  if (target.kind === 'image' || target.kind === 'paint') return { needsMerge: target.id };
  const what = target.kind === 'text' ? 'chữ' : 'hình';
  return {
    notice: `Layer này đã có ${MAX_MARKS_PER_LAYER} nét xoá, là mức tối đa. Bạn bấm Merge into picture ở cột bên phải để gộp các nét thành một ảnh rồi xoá tiếp; khi đó ${what} không sửa nội dung được nữa.`,
  };
}

/**
 * An eraser line on the selected photo, text, shape or Drawing layer. `softness` 0 to 1 fades
 * the line's edge (0 is a hard edge). A soft line on a Drawing layer is kept as a cut, since
 * brush strokes have no soft edge.
 */
export function eraserStroke(target: Layer | undefined, raw: readonly number[], size: number, softness = 0): HandResult {
  if (!isCuttable(target)) return { notice: 'Bạn chọn một layer ảnh, chữ, hình hoặc Drawing ở cột Layers rồi kéo để xoá.' };
  const why = blocked(target);
  if (why) return { notice: why };
  const line = simplifyPoints(raw, LINE_TOLERANCE);
  const soft = Math.min(1, Math.max(0, Math.round(softness * 100) / 100));
  if (target.kind === 'paint' && soft === 0) {
    if (target.strokes.length >= MAX_MARKS_PER_LAYER) return whenFull(target);
    const points = pointsToLocal(target.transform, line);
    const width = round1(size * localPerCanvasUnit(target.transform));
    return { patch: [{ op: 'updateLayer', layerId: target.id, changes: { strokes: [...target.strokes, { points, width, color: '#000000', isEraser: true }] } }], summary: `Erased part of ${target.name}` };
  }
  const cuts = target.cuts ?? [];
  if (cuts.length >= MAX_MARKS_PER_LAYER) return whenFull(target);
  const mark = { type: 'stroke' as const, points: pointsToCut(target, line), width: widthToCut(target, size), ...(soft > 0 ? { softness: soft } : {}) };
  return { patch: [{ op: 'updateLayer', layerId: target.id, changes: { cuts: [...cuts, mark] } }], summary: `Erased part of ${target.name}` };
}

/** A softening line on the selected photo layer. */
export function retouchStroke(target: Layer | undefined, raw: readonly number[], size: number, strength: RetouchStrength): HandResult {
  if (!target || target.kind !== 'image') return { notice: 'Bạn chọn một layer ảnh ở cột Layers rồi kéo qua chỗ cần làm mịn.' };
  const why = blocked(target);
  if (why) return { notice: why };
  const smooths = target.smooths ?? [];
  if (smooths.length >= MAX_MARKS_PER_LAYER) return whenFull(target);
  const unit = localPerCanvasUnit(target.transform);
  const mark = { points: pointsToLocal(target.transform, simplifyPoints(raw, LINE_TOLERANCE)), width: round1(size * unit), blur: Math.min(400, Math.max(0.5, round1(RETOUCH_BLUR[strength] * unit))) };
  return { patch: [{ op: 'updateLayer', layerId: target.id, changes: { smooths: [...smooths, mark] } }], summary: `Smoothed part of ${target.name}` };
}

/**
 * A Clone line on the selected photo layer: along the line the photo shows what is
 * `offset` away (canvas units), e.g. clean skin next to a spot.
 */
export function cloneStroke(target: Layer | undefined, raw: readonly number[], size: number, offset: { x: number; y: number }): HandResult {
  if (!target || target.kind !== 'image') return { notice: 'Bạn chọn một layer ảnh ở cột Layers rồi kéo qua chỗ cần che.' };
  const why = blocked(target);
  if (why) return { notice: why };
  const clones = target.clones ?? [];
  if (clones.length >= MAX_MARKS_PER_LAYER) return whenFull(target);
  const line = simplifyPoints(raw, LINE_TOLERANCE);
  const start = { x: line[0] ?? 0, y: line[1] ?? 0 };
  // The offset in the photo's own pixels, whole pixels so every renderer moves it the same way.
  const [ax = 0, ay = 0, bx = 0, by = 0] = pointsToLocal(target.transform, [start.x, start.y, start.x + offset.x, start.y + offset.y]);
  const mark = { points: pointsToLocal(target.transform, line), width: round1(size * localPerCanvasUnit(target.transform)), dx: Math.round(bx - ax), dy: Math.round(by - ay) };
  if (mark.dx === 0 && mark.dy === 0) return { notice: 'Chỗ lấy mẫu trùng chỗ bạn vẽ. Bạn giữ Alt (Option trên Mac) rồi bấm vào một chỗ khác để lấy mẫu.' };
  return { patch: [{ op: 'updateLayer', layerId: target.id, changes: { clones: [...clones, mark] } }], summary: `Cloned over part of ${target.name}` };
}

/** The freehand Lasso line as a closed outline, or null for a stray click. */
export function lassoOutline(raw: readonly number[]): number[] | null {
  const points = simplifyPoints(raw, OUTLINE_TOLERANCE);
  const box = pointsBounds(points);
  if (points.length < 6 || (box.right - box.left < MIN_OUTLINE && box.bottom - box.top < MIN_OUTLINE)) return null;
  return points;
}

/** Cuts the selected layer along the outline: keeps only what is inside it, or removes what is inside it. */
export function outlineCut(target: Layer | undefined, outline: readonly number[], isKept: boolean): HandResult {
  if (!isCuttable(target)) return { notice: 'Bạn chọn một layer ảnh, chữ, hình hoặc Drawing ở cột Layers để cắt theo đường vừa vẽ.' };
  const why = blocked(target);
  if (why) return { notice: why };
  const cuts = target.cuts ?? [];
  if (cuts.length >= MAX_MARKS_PER_LAYER) return whenFull(target);
  const points = pointsToCut(target, outline);
  return {
    patch: [{ op: 'updateLayer', layerId: target.id, changes: { cuts: [...cuts, { type: 'area', points, isKept }] } }],
    summary: isKept ? `Cut ${target.name} to the outlined area` : `Erased the outlined area of ${target.name}`,
  };
}

/** A filled shape with the outline as its edge. */
export function outlineShape(outline: readonly number[], color: string): { patch: DocumentPatch; summary: string; selectId: string } {
  const id = uuidv7();
  const box = outlineToPolygon(outline);
  const layer: ShapeLayer = {
    ...BASE,
    id,
    kind: 'shape',
    name: 'Shape · outline',
    shape: 'polygon',
    points: box.points,
    width: box.width,
    height: box.height,
    isFilled: true,
    fill: color,
    strokeColor: '#000000',
    strokeWidth: 0,
    transform: { x: box.x, y: box.y, scaleX: 1, scaleY: 1, rotation: 0 },
  };
  return { patch: [{ op: 'addLayer', layer, index: 0 }], summary: 'Drew a shape from an outline', selectId: id };
}
