import { DEFAULT_TEXT_LINE_HEIGHT, diacriticClashes, MAX_MARKS_PER_LAYER, TEXT_FONTS, type AdjustmentLayer, type DocumentPatch, type ImageLayer, type Layer, type LayerChanges, type PaintLayer, type ShapeLayer, type TextAlign, type TextLayer } from '@thumbdesk/shared';
import { AlignCenter, AlignLeft, AlignRight, Italic, type LucideIcon } from 'lucide-react';
import { forwardRef, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Label } from '@/components/ui/field';
import { Dot } from '@/components/ui/status';
import { cn } from '@/lib/cn';
import { textLayerName } from './new-layers';

type Props = {
  layer: Layer;
  onEdit: (patch: DocumentPatch, summary: string) => void;
  /** Shows a change on the canvas while a slider is dragged, without saving it. Null ends the preview. */
  onLive: (changes: LayerChanges | null) => void;
  /** Merges the layer's hand edits into a new picture on the server (one history step). */
  onMerge: () => void;
  /** True while that merge is under way. */
  isMerging: boolean;
  isReadOnly: boolean;
};

function NumberField({ id, label, value, min, max, step = 1, onCommit, disabled, suffix }: { id: string; label: string; value: number; min: number; max: number; step?: number; onCommit: (v: number) => void; disabled: boolean; suffix?: string }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = Number(draft);
    if (!Number.isFinite(n)) return setDraft(String(value));
    const clamped = Math.min(max, Math.max(min, n));
    if (clamped !== value) onCommit(clamped);
    else setDraft(String(value));
  };
  return (
    <div>
      <Label htmlFor={id}>
        {label}
        {suffix && <span className="ml-1 text-text-3">{suffix}</span>}
      </Label>
      <Input id={id} className="num h-7 px-2" type="number" min={min} max={max} step={step} value={draft} disabled={disabled} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
    </div>
  );
}

/**
 * The browser fires input events all the time while the colour picker is dragged. The field
 * keeps that as a local draft and saves once, when the picker closes (the native change
 * event) or the field loses focus, so one colour choice is one history row.
 */
function ColorField({ id, label, value, onCommit, disabled }: { id: string; label: string; value: string; onCommit: (v: string) => void; disabled: boolean }) {
  const shown = value.length === 7 ? value : '#ffffff';
  const [draft, setDraft] = useState(shown);
  const inputRef = useRef<HTMLInputElement>(null);
  const latest = useRef({ value: shown, onCommit });
  latest.current = { value: shown, onCommit };
  useEffect(() => setDraft(shown), [shown]);
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return undefined;
    const commit = () => {
      const picked = input.value.toLowerCase();
      if (picked !== latest.current.value.toLowerCase()) latest.current.onCommit(picked);
    };
    input.addEventListener('change', commit);
    return () => input.removeEventListener('change', commit);
  }, []);
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="flex h-7 items-center gap-1.5 rounded border border-border-strong bg-surface-2 px-1">
        <input ref={inputRef} id={id} type="color" className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0" value={draft} disabled={disabled} onChange={(e) => setDraft(e.target.value)} />
        <span className="num text-xs uppercase text-text-2">{draft}</span>
      </div>
    </div>
  );
}

/**
 * A slider that shows its value on the canvas while it is dragged and saves once, when it
 * is released (the native change event), so one drag is one history row.
 */
function SliderField({ id, label, value, min, max, onLive, onCommit, disabled }: { id: string; label: string; value: number; min: number; max: number; onLive: (v: number | null) => void; onCommit: (v: number) => void; disabled: boolean }) {
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const latest = useRef({ value, onLive, onCommit });
  latest.current = { value, onLive, onCommit };
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return undefined;
    const commit = () => {
      const picked = Number(input.value);
      latest.current.onLive(null);
      if (picked !== latest.current.value) latest.current.onCommit(picked);
    };
    input.addEventListener('change', commit);
    return () => input.removeEventListener('change', commit);
  }, []);
  return (
    <div>
      <Label htmlFor={id} hint={<span className="num">{draft}</span>}>
        {label}
      </Label>
      <input
        ref={inputRef}
        id={id}
        type="range"
        className="h-5 w-full accent-accent"
        min={min}
        max={max}
        value={draft}
        disabled={disabled}
        onChange={(e) => {
          const v = Number(e.target.value);
          setDraft(v);
          onLive(v);
        }}
      />
    </div>
  );
}

const ADJUSTMENT_SLIDERS = [
  { key: 'brightness', label: 'Brightness', min: -100, max: 100 },
  { key: 'contrast', label: 'Contrast', min: -100, max: 100 },
  { key: 'saturation', label: 'Saturation', min: -100, max: 100 },
  { key: 'hue', label: 'Hue', min: -180, max: 180 },
] as const;

function AdjustmentFields({ layer, onEdit, onLive, isReadOnly }: { layer: AdjustmentLayer } & Omit<Props, 'layer' | 'onMerge' | 'isMerging'>) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-text-2">
        {layer.region
          ? `Chỉ đổi vùng ${Math.round(layer.region.width)} × ${Math.round(layer.region.height)} đang có khung nét đứt. Các layer nằm trên layer này không bị đổi.`
          : 'Đổi sáng và màu của mọi layer nằm dưới layer này.'}
      </p>
      {ADJUSTMENT_SLIDERS.map((s) => (
        <SliderField
          key={s.key}
          id={`adjust-${s.key}`}
          label={s.label}
          value={layer[s.key]}
          min={s.min}
          max={s.max}
          disabled={isReadOnly}
          onLive={(v) => onLive(v === null ? null : { [s.key]: v })}
          onCommit={(v) => onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { [s.key]: v } }], `Set ${s.label.toLowerCase()} of ${layer.name} to ${v}`)}
        />
      ))}
    </div>
  );
}

function ShapeFields({ layer, onEdit, isReadOnly }: { layer: ShapeLayer } & Omit<Props, 'layer' | 'onLive' | 'onMerge' | 'isMerging'>) {
  const change = (changes: LayerChanges, summary: string) => onEdit([{ op: 'updateLayer', layerId: layer.id, changes }], summary);
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <NumberField id="shape-width" label="Width" value={Math.round(layer.width)} min={1} max={4000} disabled={isReadOnly} onCommit={(v) => change({ width: v }, `Set ${layer.name} width to ${v}`)} />
        <NumberField id="shape-height" label="Height" value={Math.round(layer.height)} min={1} max={4000} disabled={isReadOnly} onCommit={(v) => change({ height: v }, `Set ${layer.name} height to ${v}`)} />
        <ColorField id="shape-fill" label="Fill" value={layer.fill} disabled={isReadOnly} onCommit={(v) => change({ fill: v, isFilled: true }, `Set ${layer.name} fill to ${v}`)} />
        <ColorField id="shape-stroke-color" label="Outline" value={layer.strokeColor} disabled={isReadOnly} onCommit={(v) => change({ strokeColor: v, strokeWidth: layer.strokeWidth || 8 }, `Set ${layer.name} outline color to ${v}`)} />
        <NumberField
          id="shape-stroke-width"
          label="Outline width"
          value={layer.strokeWidth}
          min={layer.isFilled ? 0 : 1}
          max={80}
          disabled={isReadOnly}
          onCommit={(v) => change({ strokeWidth: v }, `Set ${layer.name} outline width to ${v}`)}
        />
      </div>
      <Checkbox
        label="Filled"
        checked={layer.isFilled}
        disabled={isReadOnly}
        // An unfilled shape with no outline would be invisible, so it gets one.
        onChange={(on) => change(on ? { isFilled: true } : { isFilled: false, strokeWidth: layer.strokeWidth || 8 }, on ? `Filled ${layer.name}` : `Removed the fill of ${layer.name}`)}
      />
    </div>
  );
}

const TEXT_ALIGN_BUTTONS: Array<{ id: TextAlign; label: string; icon: LucideIcon }> = [
  { id: 'left', label: 'Align lines left', icon: AlignLeft },
  { id: 'center', label: 'Center lines', icon: AlignCenter },
  { id: 'right', label: 'Align lines right', icon: AlignRight },
];

/** What the user did by hand on a photo layer, with a way back. The photo file itself is never changed. */
function ImageFields({ layer, onEdit, onMerge, isMerging, isReadOnly }: { layer: ImageLayer } & Omit<Props, 'layer' | 'onLive'>) {
  const cuts = layer.cuts?.length ?? 0;
  const smooths = layer.smooths?.length ?? 0;
  const clones = layer.clones?.length ?? 0;
  const marks = cuts + smooths + clones;
  if (marks === 0 && !layer.editedFileId) return null;
  return (
    <div className="space-y-1.5">
      {layer.editedFileId && <p className="text-xs text-text-2">Các nét sửa tay trước đây đã gộp vào một ảnh mới. Ảnh gốc vẫn nguyên; bạn bấm Undo last change ngay sau khi gộp để tách lại.</p>}
      {marks > 0 && (
        <p className="text-xs text-text-2">
          Layer này có {[cuts > 0 ? `${cuts} nét xoá hoặc vùng cắt` : '', smooths > 0 ? `${smooths} nét làm mịn` : '', clones > 0 ? `${clones} nét sao chép` : ''].filter(Boolean).join(', ')} do bạn làm tay. Ảnh gốc vẫn nguyên. Mỗi loại nhận tối đa {MAX_MARKS_PER_LAYER} nét; đủ số thì phần mềm tự gộp các nét vào một ảnh mới rồi làm tiếp.
        </p>
      )}
      <div className="flex flex-wrap gap-1.5">
        {cuts > 0 && (
          <Button size="sm" variant="outline" disabled={isReadOnly} onClick={() => onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { cuts: [] } }], `Restored the erased parts of ${layer.name}`)}>
            Restore erased parts
          </Button>
        )}
        {smooths > 0 && (
          <Button size="sm" variant="outline" disabled={isReadOnly} onClick={() => onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { smooths: [] } }], `Removed the smoothing of ${layer.name}`)}>
            Remove smoothing
          </Button>
        )}
        {clones > 0 && (
          <Button size="sm" variant="outline" disabled={isReadOnly} onClick={() => onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { clones: [] } }], `Removed the cloned patches of ${layer.name}`)}>
            Remove cloned patches
          </Button>
        )}
        {marks > 0 && (
          <Button size="sm" variant="outline" disabled={isReadOnly || isMerging} onClick={onMerge} title="Gộp các nét sửa tay vào một ảnh mới. Ảnh gốc không bị đổi.">
            {isMerging ? 'Merging…' : `Merge ${marks} edits into a new picture`}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Parts of a text, shape or brush layer cut away by hand, with a way back. */
function CutFields({ layer, onEdit, onMerge, isMerging, isReadOnly }: { layer: TextLayer | ShapeLayer | PaintLayer } & Omit<Props, 'layer' | 'onLive'>) {
  const cuts = layer.cuts?.length ?? 0;
  if (cuts === 0 && layer.kind !== 'paint') return null;
  const lost = layer.kind === 'text' ? 'chữ không sửa nội dung được nữa' : layer.kind === 'shape' ? 'hình không đổi màu, viền hay cỡ khung được nữa' : 'các nét không xoá riêng từng nét được nữa';
  return (
    <div className="space-y-1.5">
      {cuts > 0 && (
        <p className="text-xs text-text-2">
          Layer này có {cuts} nét xoá hoặc vùng cắt do bạn làm tay.{layer.kind === 'text' ? ' Chữ vẫn sửa được; phần đã xoá đi theo chữ khi bạn đổi cỡ.' : ''}
        </p>
      )}
      <p className="text-xs text-text-2">Merge into picture gộp layer thành một ảnh để xoá tiếp không giới hạn; sau đó {lost}. Bấm Undo last change ngay sau đó để quay lại.</p>
      <div className="flex flex-wrap gap-1.5">
        {cuts > 0 && (
          <Button size="sm" variant="outline" disabled={isReadOnly} onClick={() => onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { cuts: [] } }], `Restored the erased parts of ${layer.name}`)}>
            Restore erased parts
          </Button>
        )}
        <Button size="sm" variant="outline" disabled={isReadOnly || isMerging} onClick={onMerge}>
          {isMerging ? 'Merging…' : 'Merge into picture'}
        </Button>
      </div>
    </div>
  );
}

const TextFields = forwardRef<HTMLTextAreaElement, { layer: TextLayer } & Omit<Props, 'layer' | 'onLive' | 'onMerge' | 'isMerging'>>(function TextFields({ layer, onEdit, isReadOnly }, ref) {
  const [text, setText] = useState(layer.text);
  useEffect(() => setText(layer.text), [layer.text]);
  const change = (changes: LayerChanges, summary: string) => onEdit([{ op: 'updateLayer', layerId: layer.id, changes }], summary);
  const clashes = diacriticClashes(layer);
  const isUpper = layer.text === layer.text.toUpperCase() && layer.text !== layer.text.toLowerCase();
  const commitText = () => {
    const next = text.trim() === '' ? layer.text : text;
    // A layer still named after its words is renamed with them, so the Layers list stays readable.
    const rename = layer.name === textLayerName(layer.text) ? { name: textLayerName(next) } : {};
    if (next !== layer.text) change({ text: next, ...rename }, `Changed text to "${next.replace(/\n/g, ' ')}"`);
    else setText(layer.text);
  };
  return (
    <div className="space-y-2">
      <div>
        <Label htmlFor="text-content">Text</Label>
        <textarea
          ref={ref}
          id="text-content"
          rows={2}
          maxLength={200}
          value={text}
          disabled={isReadOnly}
          onChange={(e) => setText(e.target.value)}
          onBlur={commitText}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              commitText();
            }
          }}
          className="w-full resize-none rounded border border-border-strong bg-surface-2 px-2 py-1.5 text-sm"
        />
      </div>
      <div className="grid grid-cols-[1fr_auto] items-end gap-2">
        <div>
          <Label htmlFor="font-family">Font</Label>
          <select
            id="font-family"
            className="h-7 w-full rounded border border-border-strong bg-surface-2 px-2 text-xs"
            value={layer.fontFamily}
            disabled={isReadOnly}
            onChange={(e) => change({ fontFamily: e.target.value }, `Set font to ${e.target.value}`)}
          >
            {/* A font the app does not offer (older designs) stays listed, so opening the layer changes nothing. */}
            {[...new Set([layer.fontFamily, ...TEXT_FONTS])].map((font) => (
              <option key={font} value={font}>
                {font}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          className="h-7 rounded border border-border-strong px-2 text-xs text-text-2 hover:bg-surface-2 hover:text-text disabled:cursor-not-allowed disabled:text-text-3"
          disabled={isReadOnly || layer.text === (isUpper ? layer.text.toLowerCase() : layer.text.toUpperCase())}
          title={isUpper ? 'Đổi sang chữ thường' : 'Đổi sang chữ in hoa'}
          onClick={() => {
            const next = isUpper ? layer.text.toLowerCase() : layer.text.toUpperCase();
            const rename = layer.name === textLayerName(layer.text) ? { name: textLayerName(next) } : {};
            change({ text: next, ...rename }, `Changed text to "${next.replace(/\n/g, ' ')}"`);
          }}
        >
          {isUpper ? 'lowercase' : 'UPPERCASE'}
        </button>
      </div>
      <div className="flex items-end gap-3">
      <div>
        <p className="mb-1 text-xs font-medium text-text-2">Align</p>
        <div className="flex gap-1" role="group" aria-label="Line alignment" title="Căn các dòng trong khối chữ. Thấy rõ khi chữ có từ 2 dòng, xuống dòng bằng Shift+Enter.">
          {TEXT_ALIGN_BUTTONS.map((a) => {
            const isActive = (layer.align ?? 'left') === a.id;
            return (
              <button
                key={a.id}
                type="button"
                aria-label={a.label}
                aria-pressed={isActive}
                disabled={isReadOnly}
                onClick={() => !isActive && change({ align: a.id }, `Aligned the lines of ${layer.name} ${a.id}`)}
                className={cn(
                  'flex h-7 w-8 items-center justify-center rounded border disabled:cursor-not-allowed disabled:opacity-50',
                  isActive ? 'border-accent bg-accent-soft text-accent' : 'border-border-strong text-text-2 hover:bg-surface-2 hover:text-text',
                )}
              >
                <a.icon className="h-3.5 w-3.5" aria-hidden />
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <p className="mb-1 text-xs font-medium text-text-2">Style</p>
        <button
          type="button"
          aria-label="Italic"
          aria-pressed={Boolean(layer.italic)}
          title="Chữ nghiêng 12°. Font không có bản nghiêng riêng, nên ThumbDesk nghiêng chữ; file PSD dùng Faux Italic."
          disabled={isReadOnly}
          onClick={() => change({ italic: !layer.italic }, layer.italic ? `Made ${layer.name} upright` : `Made ${layer.name} italic`)}
          className={cn(
            'flex h-7 w-8 items-center justify-center rounded border disabled:cursor-not-allowed disabled:opacity-50',
            layer.italic ? 'border-accent bg-accent-soft text-accent' : 'border-border-strong text-text-2 hover:bg-surface-2 hover:text-text',
          )}
        >
          <Italic className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <NumberField id="letter-spacing" label="Letter spacing" value={layer.letterSpacing ?? 0} min={-20} max={200} disabled={isReadOnly} onCommit={(v) => change({ letterSpacing: v }, `Set letter spacing to ${v}`)} />
        <NumberField
          id="line-height"
          label="Line height"
          value={layer.lineHeight ?? DEFAULT_TEXT_LINE_HEIGHT}
          min={0.6}
          max={3}
          step={0.05}
          disabled={isReadOnly}
          onCommit={(v) => change({ lineHeight: Math.round(v * 100) / 100 }, `Set line height to ${Math.round(v * 100) / 100}`)}
        />
      </div>
      {clashes.length > 0 && (
        <div className="rounded border border-warning/40 bg-warning/10 px-2 py-1.5 text-xs" role="status">
          <p className="flex items-center gap-1.5">
            <Dot tone="warning" />
            Accents may touch
          </p>
          <p className="mt-0.5 text-text-2">
            Dấu ở dòng {clashes.map((c) => c.line).join(', ')} có thể chạm dòng trên. Bạn tăng Line height lên {Math.max(...clashes.map((c) => c.neededLineHeight))} hoặc bỏ viền.
          </p>
          <Button
            size="sm"
            variant="outline"
            className="mt-1"
            disabled={isReadOnly}
            onClick={() => {
              const v = Math.max(...clashes.map((c) => c.neededLineHeight));
              change({ lineHeight: v }, `Set line height to ${v} so the accents clear`);
            }}
          >
            Set line height to {Math.max(...clashes.map((c) => c.neededLineHeight))}
          </Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <NumberField id="font-size" label="Size" suffix="px" value={layer.fontSize} min={4} max={600} disabled={isReadOnly} onCommit={(v) => change({ fontSize: v }, `Set text size to ${v}`)} />
        <ColorField id="fill" label="Color" value={layer.fill} disabled={isReadOnly} onCommit={(v) => change({ fill: v }, `Set text color to ${v}`)} />
        <ColorField id="stroke-color" label="Outline" value={layer.strokeColor ?? '#000000'} disabled={isReadOnly} onCommit={(v) => change({ strokeColor: v, strokeWidth: layer.strokeWidth || 6 }, `Set outline color to ${v}`)} />
        <NumberField id="stroke-width" label="Outline width" value={layer.strokeWidth ?? 0} min={0} max={80} disabled={isReadOnly} onCommit={(v) => change({ strokeWidth: v, strokeColor: layer.strokeColor ?? '#000000' }, `Set outline width to ${v}`)} />
      </div>
      <Checkbox
        label="Shadow"
        checked={Boolean(layer.shadow && layer.shadow.color !== 'rgba(0,0,0,0)')}
        disabled={isReadOnly}
        onChange={(on) =>
          change({ shadow: on ? { color: 'rgba(0,0,0,0.55)', blur: 0, x: 0, y: 8 } : { color: 'rgba(0,0,0,0)', blur: 0, x: 0, y: 0 } }, on ? 'Added text shadow' : 'Removed text shadow')
        }
      />
    </div>
  );
});

/**
 * Properties of the selected layer: opacity for all, position for all but adjustments;
 * content, font, alignment, spacing, size, colours, outline and shadow for text; size, fill
 * and outline for shapes; light and colour sliders for adjustments; the hand edits of a
 * photo with a way to take them back.
 */
export const PropertiesPanel = forwardRef<HTMLTextAreaElement, Props>(function PropertiesPanel({ layer, onEdit, onLive, onMerge, isMerging, isReadOnly }, ref) {
  const t = layer.transform;
  const disabled = isReadOnly || layer.isLocked;
  const setTransform = (changes: Partial<typeof t>, summary: string) => onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { transform: { ...t, ...changes } } }], summary);
  return (
    <div className="space-y-2">
      {layer.isLocked && <p className="text-xs text-text-2">Layer đang khoá. Bạn mở khoá ở danh sách trên để sửa.</p>}
      {layer.kind === 'text' && <TextFields ref={ref} layer={layer} onEdit={onEdit} isReadOnly={disabled} />}
      {layer.kind === 'shape' && <ShapeFields layer={layer} onEdit={onEdit} isReadOnly={disabled} />}
      {layer.kind === 'image' && <ImageFields layer={layer} onEdit={onEdit} onMerge={onMerge} isMerging={isMerging} isReadOnly={disabled} />}
      {layer.kind === 'paint' && <p className="text-xs text-text-2">Layer nét vẽ tay, {layer.strokes.length} nét. Bạn dùng Brush để vẽ thêm và Eraser để xoá bớt.</p>}
      {(layer.kind === 'text' || layer.kind === 'shape' || layer.kind === 'paint') && <CutFields layer={layer} onEdit={onEdit} onMerge={onMerge} isMerging={isMerging} isReadOnly={disabled} />}
      {layer.kind === 'adjustment' && <AdjustmentFields layer={layer} onEdit={onEdit} onLive={onLive} isReadOnly={disabled} />}
      {layer.kind !== 'adjustment' && (
        <div className="grid grid-cols-3 gap-2">
          <NumberField id="pos-x" label="X" value={Math.round(t.x)} min={-5000} max={5000} disabled={disabled} onCommit={(v) => setTransform({ x: v }, `Moved ${layer.name}`)} />
          <NumberField id="pos-y" label="Y" value={Math.round(t.y)} min={-5000} max={5000} disabled={disabled} onCommit={(v) => setTransform({ y: v }, `Moved ${layer.name}`)} />
          <NumberField id="rotation" label="Rotate" value={Math.round(t.rotation)} min={-360} max={360} disabled={disabled} onCommit={(v) => setTransform({ rotation: v }, `Rotated ${layer.name} to ${v}°`)} />
        </div>
      )}
      <NumberField
        id="opacity"
        label="Opacity"
        suffix="%"
        value={Math.round(layer.opacity * 100)}
        min={0}
        max={100}
        disabled={disabled}
        onCommit={(v) => onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { opacity: v / 100 } }], `Set ${layer.name} opacity to ${v}%`)}
      />
    </div>
  );
});
