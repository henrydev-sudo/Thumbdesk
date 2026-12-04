import type { DocumentPatch, Layer, LayerChanges, TextLayer } from '@thumbdesk/shared';
import { forwardRef, useEffect, useRef, useState } from 'react';
import { Checkbox, Input, Label } from '@/components/ui/field';

type Props = { layer: Layer; onEdit: (patch: DocumentPatch, summary: string) => void; isReadOnly: boolean };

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

const TextFields = forwardRef<HTMLTextAreaElement, { layer: TextLayer } & Omit<Props, 'layer'>>(function TextFields({ layer, onEdit, isReadOnly }, ref) {
  const [text, setText] = useState(layer.text);
  useEffect(() => setText(layer.text), [layer.text]);
  const change = (changes: LayerChanges, summary: string) => onEdit([{ op: 'updateLayer', layerId: layer.id, changes }], summary);
  const commitText = () => {
    const next = text.trim() === '' ? layer.text : text;
    if (next !== layer.text) change({ text: next }, `Changed text to "${next.replace(/\n/g, ' ')}"`);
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

/** Properties of the selected layer: opacity and position for all; content, size, colours, outline and shadow for text. */
export const PropertiesPanel = forwardRef<HTMLTextAreaElement, Props>(function PropertiesPanel({ layer, onEdit, isReadOnly }, ref) {
  const t = layer.transform;
  const disabled = isReadOnly || layer.isLocked;
  const setTransform = (changes: Partial<typeof t>, summary: string) => onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { transform: { ...t, ...changes } } }], summary);
  return (
    <div className="space-y-2">
      {layer.isLocked && <p className="text-xs text-text-2">Layer đang khoá. Bạn mở khoá ở danh sách trên để sửa.</p>}
      {layer.kind === 'text' && <TextFields ref={ref} layer={layer} onEdit={onEdit} isReadOnly={disabled} />}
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
