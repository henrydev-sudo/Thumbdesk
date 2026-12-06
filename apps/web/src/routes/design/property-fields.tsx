import { useEffect, useRef, useState } from 'react';
import { Input, Label } from '@/components/ui/field';

export function NumberField({ id, label, value, min, max, step = 1, onCommit, disabled, suffix }: { id: string; label: string; value: number; min: number; max: number; step?: number; onCommit: (v: number) => void; disabled: boolean; suffix?: string }) {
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
export function ColorField({ id, label, value, onCommit, disabled }: { id: string; label: string; value: string; onCommit: (v: string) => void; disabled: boolean }) {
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
export function SliderField({ id, label, value, min, max, onLive, onCommit, disabled }: { id: string; label: string; value: number; min: number; max: number; onLive: (v: number | null) => void; onCommit: (v: number) => void; disabled: boolean }) {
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
