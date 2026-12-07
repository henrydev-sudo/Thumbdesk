import {
  BLEND_LABELS,
  BLEND_MODES,
  FADE_PRESETS,
  fadePreset,
  fadePresetOf,
  MAX_FADES_PER_LAYER,
  type BlendMode,
  type DocumentPatch,
  type Fade,
  type FadePreset,
  type Gradient,
  type Layer,
  type LayerChanges,
  type ShapeLayer,
  type TextLayer,
} from '@thumbdesk/shared';
import { X } from 'lucide-react';
import { Checkbox, Label } from '@/components/ui/field';
import { ColorField, NumberField, SliderField } from './property-fields';

type Edit = (patch: DocumentPatch, summary: string) => void;

const FADE_LABELS: Record<FadePreset, string> = { bottom: 'Bottom', top: 'Top', left: 'Left', right: 'Right', oval: 'Oval' };

function fadeLabel(fade: Fade): string {
  const p = fadePresetOf(fade);
  if (!p) return fade.kind === 'radial' ? 'Oval fade' : 'Gradient fade';
  return p.preset === 'oval' ? 'Oval fade' : `Fade to ${p.preset}`;
}

/**
 * How a photo, text, shape or drawing lies on what is under it (docs/11): blend mode,
 * clipping to the layer below, and soft fades that melt it into the background.
 */
export function BlendSection({ layer, onEdit, onLive, isReadOnly }: { layer: Layer; onEdit: Edit; onLive: (changes: LayerChanges | null) => void; isReadOnly: boolean }) {
  if (layer.kind !== 'image' && layer.kind !== 'text' && layer.kind !== 'shape' && layer.kind !== 'paint') return null;
  const change = (changes: LayerChanges, summary: string) => onEdit([{ op: 'updateLayer', layerId: layer.id, changes }], summary);
  const mode: BlendMode = layer.blendMode ?? 'normal';
  const fades = layer.fades ?? [];
  const setFades = (next: Fade[], summary: string) => change({ fades: next }, summary);
  return (
    <div className="space-y-2 border-t border-border pt-2">
      <div>
        <Label htmlFor="blend-mode">Blend</Label>
        <select
          id="blend-mode"
          className="h-7 w-full rounded border border-border-strong bg-surface-2 px-2 text-xs"
          value={mode}
          disabled={isReadOnly}
          title="Cách layer trộn với phần bên dưới. Multiply làm tối, Screen làm sáng, Overlay tăng tương phản."
          onChange={(e) => {
            const next = e.target.value as BlendMode;
            change({ blendMode: next }, `Set ${layer.name} blend to ${BLEND_LABELS[next]}`);
          }}
        >
          {BLEND_MODES.map((m) => (
            <option key={m} value={m}>
              {BLEND_LABELS[m]}
            </option>
          ))}
        </select>
      </div>
      <Checkbox
        label="Clip to layer below"
        description="Chỉ hiện trong phần có hình của layer ngay dưới, ví dụ ảnh nằm trong chữ."
        checked={Boolean(layer.isClipped)}
        disabled={isReadOnly}
        onChange={(on) => change({ isClipped: on }, on ? `Clipped ${layer.name} to the layer below` : `Released ${layer.name} from the layer below`)}
      />
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-text-2">Fade</p>
        {fades.map((fade, i) => {
          const p = fadePresetOf(fade);
          const without = fades.filter((_, j) => j !== i);
          return (
            <div key={i} className="rounded border border-border px-2 py-1.5">
              <div className="flex items-center justify-between text-xs">
                <span>{fadeLabel(fade)}</span>
                <button type="button" className="rounded p-0.5 text-text-2 hover:bg-surface-2 hover:text-text disabled:opacity-50" aria-label={`Remove ${fadeLabel(fade)}`} disabled={isReadOnly} onClick={() => setFades(without, `Removed a fade from ${layer.name}`)}>
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
              {p && (
                <SliderField
                  id={`fade-size-${i}`}
                  label="Size %"
                  value={Math.round(p.size * 100)}
                  min={5}
                  max={100}
                  disabled={isReadOnly}
                  onLive={(v) => onLive(v === null ? null : { fades: fades.map((f, j) => (j === i ? fadePreset(p.preset, v / 100) : f)) })}
                  onCommit={(v) => setFades(fades.map((f, j) => (j === i ? fadePreset(p.preset, v / 100) : f)), `Set the fade of ${layer.name} to ${v}%`)}
                />
              )}
            </div>
          );
        })}
        {fades.length < MAX_FADES_PER_LAYER ? (
          <div className="flex flex-wrap gap-1" role="group" aria-label="Add a fade" title="Làm mờ dần layer về một phía để hoà vào nền. Kéo Size để đổi độ dài vùng mờ.">
            {FADE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={isReadOnly}
                className="h-7 rounded border border-border-strong px-2 text-xs text-text-2 hover:bg-surface-2 hover:text-text disabled:cursor-not-allowed disabled:opacity-50"
                onClick={() => setFades([...fades, fadePreset(preset)], `Faded ${layer.name} ${preset === 'oval' ? 'around an oval' : `towards the ${preset}`}`)}
              >
                {FADE_LABELS[preset]}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-xs text-text-2">Layer đã có {MAX_FADES_PER_LAYER} vùng mờ, là mức tối đa.</p>
        )}
      </div>
    </div>
  );
}

/** A two-colour gradient in place of the flat fill of a text or shape layer. */
export function GradientFields({ layer, onEdit, isReadOnly }: { layer: TextLayer | ShapeLayer; onEdit: Edit; isReadOnly: boolean }) {
  const change = (changes: LayerChanges, summary: string) => onEdit([{ op: 'updateLayer', layerId: layer.id, changes }], summary);
  const g = layer.fillGradient;
  const setGradient = (next: Gradient, summary: string) => change({ fillGradient: next }, summary);
  return (
    <div className="space-y-2">
      <Checkbox
        label="Gradient fill"
        description={layer.kind === 'text' && layer.styles?.length ? 'Các chữ đã tô màu riêng vẫn giữ màu của chúng.' : undefined}
        checked={Boolean(g)}
        disabled={isReadOnly}
        onChange={(on) =>
          change(
            on ? { fillGradient: { from: layer.fill.length === 7 ? layer.fill : '#ffffff', to: '#ffd400', angle: 90 } } : { fillGradient: null },
            on ? `Gave ${layer.name} a gradient fill` : `Removed the gradient fill of ${layer.name}`,
          )
        }
      />
      {g && (
        <div className="grid grid-cols-3 gap-2">
          <ColorField id="gradient-from" label="From" value={g.from} disabled={isReadOnly} onCommit={(v) => setGradient({ ...g, from: v }, `Set the gradient of ${layer.name} to start at ${v}`)} />
          <ColorField id="gradient-to" label="To" value={g.to} disabled={isReadOnly} onCommit={(v) => setGradient({ ...g, to: v }, `Set the gradient of ${layer.name} to end at ${v}`)} />
          <NumberField id="gradient-angle" label="Angle" suffix="°" value={g.angle} min={-360} max={360} disabled={isReadOnly} onCommit={(v) => setGradient({ ...g, angle: v }, `Set the gradient angle of ${layer.name} to ${v}°`)} />
        </div>
      )}
    </div>
  );
}
