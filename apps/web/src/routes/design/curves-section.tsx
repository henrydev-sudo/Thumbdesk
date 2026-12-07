import { CURVE_PRESETS, curveTable, IDENTITY_CURVE, MAX_CURVE_POINTS, type AdjustmentLayer, type CurveChannel, type CurvePoint, type Curves, type DocumentPatch, type LayerChanges } from '@thumbdesk/shared';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/field';
import { NumberField } from './property-fields';

type Props = {
  layer: AdjustmentLayer;
  onEdit: (patch: DocumentPatch, summary: string) => void;
  onLive: (changes: LayerChanges | null) => void;
  isReadOnly: boolean;
};

const CHANNELS: Array<{ value: CurveChannel; label: string; color: string }> = [
  { value: 'rgb', label: 'RGB', color: '#E8ECF1' },
  { value: 'red', label: 'Red', color: '#E5484D' },
  { value: 'green', label: 'Green', color: '#30A46C' },
  { value: 'blue', label: 'Blue', color: '#4E80EE' },
];

const SIZE = 192;
const toView = (level: number) => (level / 255) * SIZE;
const toLevel = (view: number) => Math.round(Math.min(255, Math.max(0, (view / SIZE) * 255)));

/** The points of one channel, the straight line when the channel has none. */
function pointsOf(curves: Curves | undefined, channel: CurveChannel): CurvePoint[] {
  return [...(curves?.[channel] ?? IDENTITY_CURVE)];
}

/** `points` with point `i` moved to (x, y), kept between its neighbours so the order holds. */
function movePoint(points: CurvePoint[], i: number, x: number, y: number): CurvePoint[] {
  const low = i === 0 ? 0 : (points[i - 1]?.x ?? 0) + 1;
  const high = i === points.length - 1 ? 255 : (points[i + 1]?.x ?? 255) - 1;
  return points.map((p, k) => (k === i ? { x: Math.min(high, Math.max(low, Math.round(x))), y: Math.min(255, Math.max(0, Math.round(y))) } : p));
}

/** The SVG path of a channel's curve, drawn from the same table the renderers use. */
function curvePath(points: CurvePoint[]): string {
  const table = curveTable(points);
  const parts: string[] = [];
  for (let i = 0; i < 256; i += 3) parts.push(`${i === 0 ? 'M' : 'L'}${toView(i).toFixed(1)},${(SIZE - toView(table[i] as number)).toFixed(1)}`);
  parts.push(`L${SIZE},${(SIZE - toView(table[255] as number)).toFixed(1)}`);
  return parts.join(' ');
}

/**
 * Curves of an adjustment layer (docs/11): a small graph of input against output levels.
 * Drag a point to bend the curve, click the graph to add a point, double-click a point (or
 * Remove point) to take it away. Points take the arrow keys and have number fields too.
 * Dragging shows on the canvas at once and saves once, when the point is let go.
 */
export function CurvesSection({ layer, onEdit, onLive, isReadOnly }: Props) {
  const [channel, setChannel] = useState<CurveChannel>('rgb');
  const [selected, setSelected] = useState(0);
  /** Curves being dragged or moved by keys, shown on the canvas but not saved yet. */
  const [draft, setDraft] = useState<Curves | null>(null);
  const dragging = useRef<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const shown = draft ?? layer.curves;
  const points = pointsOf(shown, channel);
  const index = Math.min(selected, points.length - 1);
  const point = points[index] as CurvePoint;
  const channelLabel = CHANNELS.find((c) => c.value === channel)?.label ?? 'RGB';
  const color = CHANNELS.find((c) => c.value === channel)?.color ?? '#E8ECF1';
  const isEnd = index === 0 || index === points.length - 1;

  const withPoints = (next: CurvePoint[]): Curves => ({ ...(shown ?? {}), [channel]: next });
  const preview = (next: Curves) => {
    setDraft(next);
    onLive({ curves: next });
  };
  const commit = (next: Curves | null, summary: string) => {
    setDraft(null);
    onLive(null);
    // A point on the straight line is kept, so it can be dragged later; null takes the curves off.
    const value = next && Object.keys(next).length > 0 ? next : null;
    if (JSON.stringify(value) === JSON.stringify(layer.curves ?? null)) return;
    onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { curves: value } }], summary);
  };
  const bent = `Bent the ${channelLabel} curve of ${layer.name}`;

  /** Where the pointer is, in levels. */
  const levelsAt = (e: PointerEvent<SVGSVGElement>): { x: number; y: number } => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    return { x: toLevel(((e.clientX - box.left) / box.width) * SIZE), y: 255 - toLevel(((e.clientY - box.top) / box.height) * SIZE) };
  };

  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (isReadOnly || e.button !== 0) return;
    const at = levelsAt(e);
    const hit = points.findIndex((p) => Math.abs(p.x - at.x) <= 8 && Math.abs(p.y - at.y) <= 8);
    let i = hit;
    let next = points;
    if (hit < 0) {
      // A click on the graph adds a point there, on a level no other point has.
      if (points.length >= MAX_CURVE_POINTS || points.some((p) => p.x === at.x)) return;
      next = [...points, at].sort((a, b) => a.x - b.x);
      i = next.findIndex((p) => p.x === at.x);
      preview(withPoints(next));
    }
    setSelected(i);
    dragging.current = i;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const i = dragging.current;
    if (i === null) return;
    const at = levelsAt(e);
    preview(withPoints(movePoint(points, i, at.x, at.y)));
  };
  const onPointerUp = () => {
    if (dragging.current === null) return;
    dragging.current = null;
    // A click on a point without moving it changes nothing.
    if (draft) commit(draft, bent);
  };

  const removePoint = (i: number) => {
    if (isReadOnly || i === 0 || i === points.length - 1) return;
    setSelected(Math.max(0, i - 1));
    commit(withPoints(points.filter((_, k) => k !== i)), `Removed a point from the ${channelLabel} curve of ${layer.name}`);
  };

  const onPointKey = (e: KeyboardEvent<SVGCircleElement>, i: number) => {
    const step = e.shiftKey ? 10 : 1;
    const p = points[i] as CurvePoint;
    const moves: Record<string, [number, number]> = { ArrowUp: [0, step], ArrowDown: [0, -step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] };
    const move = moves[e.key];
    if (move) {
      e.preventDefault();
      preview(withPoints(movePoint(points, i, p.x + move[0], p.y + move[1])));
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      removePoint(i);
    } else if (e.key === 'Enter' && draft) {
      commit(draft, bent);
    }
  };

  return (
    <div className="space-y-1.5">
      <p className="pt-1 text-xs font-medium text-text-2">Curves</p>
      <Segmented value={channel} options={CHANNELS.map((c) => ({ value: c.value, label: c.label }))} onChange={(v) => {
          setChannel(v);
          setSelected(0);
        }} ariaLabel="Curve channel" />
      <svg
        ref={svgRef}
        viewBox={`-6 -6 ${SIZE + 12} ${SIZE + 12}`}
        className="block aspect-square w-full max-w-[220px] touch-none select-none rounded border border-border-strong bg-surface-2"
        role="group"
        aria-label={`${channelLabel} curve: input level across, output level up`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {[0.25, 0.5, 0.75].map((f) => (
          <g key={f} stroke="#2A323C" strokeWidth={1}>
            <line x1={SIZE * f} y1={0} x2={SIZE * f} y2={SIZE} />
            <line x1={0} y1={SIZE * f} x2={SIZE} y2={SIZE * f} />
          </g>
        ))}
        <rect x={0} y={0} width={SIZE} height={SIZE} fill="none" stroke="#3A4552" />
        <line x1={0} y1={SIZE} x2={SIZE} y2={0} stroke="#5B6472" strokeDasharray="3 3" />
        <path d={curvePath(points)} fill="none" stroke={color} strokeWidth={2} />
        {points.map((p, i) => (
          <circle
            key={`${i}-${p.x}`}
            cx={toView(p.x)}
            cy={SIZE - toView(p.y)}
            r={i === index ? 5.5 : 4.5}
            fill={i === index ? color : '#171D24'}
            stroke={color}
            strokeWidth={2}
            tabIndex={isReadOnly ? -1 : 0}
            role="button"
            aria-label={`Point ${i + 1}: input ${p.x}, output ${p.y}`}
            className="cursor-grab outline-none focus-visible:stroke-accent"
            onFocus={() => setSelected(i)}
            onBlur={() => draft && dragging.current === null && commit(draft, bent)}
            onKeyDown={(e) => onPointKey(e, i)}
            onDoubleClick={() => removePoint(i)}
          />
        ))}
      </svg>
      <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
        <NumberField
          id="curve-input"
          label="Input"
          value={point.x}
          min={0}
          max={255}
          disabled={isReadOnly}
          onCommit={(v) => commit(withPoints(movePoint(points, index, v, point.y)), bent)}
        />
        <NumberField
          id="curve-output"
          label="Output"
          value={point.y}
          min={0}
          max={255}
          disabled={isReadOnly}
          onCommit={(v) => commit(withPoints(movePoint(points, index, point.x, v)), bent)}
        />
        <Button size="sm" variant="ghost" disabled={isReadOnly || isEnd} onClick={() => removePoint(index)}>
          Remove point
        </Button>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Curve presets">
        {CURVE_PRESETS.map((preset) => (
          <Button key={preset.id} size="sm" variant="outline" disabled={isReadOnly} onClick={() => commit(preset.curves, `Applied the ${preset.label} curve to ${layer.name}`)}>
            {preset.label}
          </Button>
        ))}
        <Button size="sm" variant="ghost" disabled={isReadOnly || !layer.curves} onClick={() => commit(null, `Reset the curves of ${layer.name}`)}>
          Reset
        </Button>
      </div>
      <p className="text-xs text-text-2">Bạn kéo điểm để uốn đường cong, bấm vào ô để thêm điểm (tối đa {MAX_CURVE_POINTS}), bấm đúp để bỏ điểm. Phím mũi tên dời điểm đang chọn, giữ Shift để dời 10.</p>
    </div>
  );
}
