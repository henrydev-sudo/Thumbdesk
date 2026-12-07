import { darkerShade, defaultEffect, EFFECT_KINDS, EFFECT_LABELS, MAX_EFFECTS_PER_LAYER, type DocumentPatch, type EffectKind, type ImageLayer, type LayerChanges, type LayerEffect, type PaintLayer, type ShapeLayer, type TextLayer } from '@thumbdesk/shared';
import { ChevronDown, ChevronRight, Eye, EyeOff, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { ColorField, SliderField } from './property-fields';

export type EffectHost = ImageLayer | TextLayer | ShapeLayer | PaintLayer;

type NumberKey<E> = { [K in keyof E]: E[K] extends number ? K : never }[keyof E];
type Slider<E> = { key: NumberKey<E>; label: string; min: number; max: number; percent?: boolean };

/** The sliders of each kind of effect; opacity is shown as a percentage. */
const SLIDERS: { [K in EffectKind]: Array<Slider<Extract<LayerEffect, { kind: K }>>> } = {
  stroke: [
    { key: 'size', label: 'Size', min: 1, max: 60 },
    { key: 'opacity', label: 'Opacity', min: 0, max: 100, percent: true },
  ],
  shadow: [
    { key: 'opacity', label: 'Opacity', min: 0, max: 100, percent: true },
    { key: 'angle', label: 'Angle', min: -180, max: 180 },
    { key: 'distance', label: 'Distance', min: 0, max: 200 },
    { key: 'blur', label: 'Softness', min: 0, max: 100 },
  ],
  glow: [
    { key: 'size', label: 'Size', min: 1, max: 100 },
    { key: 'opacity', label: 'Opacity', min: 0, max: 100, percent: true },
  ],
  rimLight: [
    { key: 'size', label: 'Width', min: 1, max: 100 },
    { key: 'opacity', label: 'Strength', min: 0, max: 100, percent: true },
  ],
  light: [
    { key: 'brightness', label: 'Brightness', min: -100, max: 100 },
    { key: 'contrast', label: 'Contrast', min: -100, max: 100 },
    { key: 'saturation', label: 'Saturation', min: -100, max: 100 },
    { key: 'hue', label: 'Hue', min: -180, max: 180 },
  ],
  extrude: [
    { key: 'depth', label: 'Depth', min: 1, max: 80 },
    { key: 'angle', label: 'Angle', min: -180, max: 180 },
    { key: 'opacity', label: 'Opacity', min: 0, max: 100, percent: true },
  ],
};

/** Vietnamese one-liner under an open effect. */
const EFFECT_HELP: Record<EffectKind, string> = {
  stroke: 'Viền bao ngoài mép layer, như viền trắng quanh người đã tách nền.',
  shadow: 'Bóng đổ dưới layer. Góc 90 là đổ thẳng xuống.',
  glow: 'Quầng sáng mềm quanh mép layer, nằm dưới layer.',
  rimLight: 'Ánh sáng chạy dọc mép trong của layer, làm người nổi khỏi nền.',
  light: 'Chỉnh sáng và màu chỉ cho layer này, các layer khác giữ nguyên.',
  extrude: 'Khối 3D: hình của layer kéo dài theo góc, nằm dưới layer. Góc 45 là xuống bên phải. Màu thứ hai tô đầu xa của khối.',
};

function newEffectId(): string {
  return `fx-${crypto.randomUUID().slice(0, 8)}`;
}

const lower = (kind: EffectKind) => EFFECT_LABELS[kind].toLowerCase();

/** The colour of the layer's letters or shape, for a 3D depth a few steps darker. */
function fillOf(layer: EffectHost): string | null {
  return layer.kind === 'text' || layer.kind === 'shape' ? layer.fill : null;
}

/** One numeric setting of an effect, read without widening to every effect kind. */
function valueOf(effect: LayerEffect, key: string): number {
  const v: unknown = (effect as Record<string, unknown>)[key];
  return typeof v === 'number' ? v : 0;
}

/**
 * The layer's effects (docs/10): outline, drop shadow, outer glow, rim light and light and
 * colour, each switched on and off, edited or removed on its own. They are drawn again from
 * the layer's pixels every time, so the photo underneath is never changed.
 */
export function EffectsSection({
  layer,
  onEdit,
  onLive,
  isReadOnly,
  openEffectId,
  onOpenEffect,
}: {
  layer: EffectHost;
  onEdit: (patch: DocumentPatch, summary: string) => void;
  onLive: (changes: LayerChanges | null) => void;
  isReadOnly: boolean;
  openEffectId: string | null;
  onOpenEffect: (id: string | null) => void;
}) {
  const effects = layer.effects ?? [];
  const isFull = effects.length >= MAX_EFFECTS_PER_LAYER;
  const save = (next: LayerEffect[], summary: string) => onEdit([{ op: 'updateLayer', layerId: layer.id, changes: { effects: next } }], summary);
  const replace = (id: string, changes: Partial<LayerEffect>): LayerEffect[] => effects.map((e) => (e.id === id ? ({ ...e, ...changes } as LayerEffect) : e));

  const add = (kind: EffectKind) => {
    const made = defaultEffect(kind, newEffectId());
    const fill = fillOf(layer);
    const effect: LayerEffect = made.kind === 'extrude' && fill ? { ...made, color: darkerShade(fill) } : made;
    // A 3D depth goes under the outline and glow, so they wrap the whole block.
    const at = kind === 'extrude' ? effects.findIndex((e) => e.kind === 'stroke' || e.kind === 'glow') : -1;
    const next = at < 0 ? [...effects, effect] : [...effects.slice(0, at), effect, ...effects.slice(at)];
    save(next, `Added ${lower(kind)} to ${layer.name}`);
    onOpenEffect(effect.id);
  };
  const addSticker = () => {
    const outline: LayerEffect = { ...(defaultEffect('stroke', newEffectId()) as Extract<LayerEffect, { kind: 'stroke' }>), size: 12 };
    const shadow: LayerEffect = { ...(defaultEffect('shadow', newEffectId()) as Extract<LayerEffect, { kind: 'shadow' }>), opacity: 0.5, distance: 8, blur: 18 };
    save([...effects, shadow, outline], `Added a sticker outline to ${layer.name}`);
    onOpenEffect(outline.id);
  };

  return (
    <section className="space-y-1.5 border-t border-border pt-2" aria-label="Effects">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-text-2">Effects</p>
        <select
          aria-label="Add effect"
          className="h-7 rounded border border-border-strong bg-surface-2 px-2 text-xs disabled:cursor-not-allowed disabled:opacity-50"
          value=""
          disabled={isReadOnly || isFull}
          title={isFull ? `Mỗi layer có tối đa ${MAX_EFFECTS_PER_LAYER} hiệu ứng.` : undefined}
          onChange={(e) => {
            const kind = EFFECT_KINDS.find((k) => k === e.target.value);
            if (kind) add(kind);
          }}
        >
          <option value="" disabled>
            Add effect
          </option>
          {EFFECT_KINDS.map((k) => (
            <option key={k} value={k}>
              {EFFECT_LABELS[k]}
            </option>
          ))}
        </select>
      </div>
      {effects.length === 0 ? (
        <div className="space-y-1.5">
          <p className="text-xs text-text-2">Chưa có hiệu ứng. Bạn thêm viền, bóng, phát sáng hoặc chỉnh sáng riêng cho layer này; ảnh gốc không bị đổi.</p>
          {layer.kind === 'image' && (
            <Button size="sm" variant="outline" disabled={isReadOnly || effects.length + 2 > MAX_EFFECTS_PER_LAYER} onClick={addSticker} title="Viền trắng 12 và bóng mềm, kiểu sticker quanh người đã tách nền.">
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              Add sticker outline
            </Button>
          )}
        </div>
      ) : (
        <ul className="space-y-1" aria-label={`Effects of ${layer.name}`}>
          {effects.map((effect) => {
            const isOpen = effect.id === openEffectId;
            const label = EFFECT_LABELS[effect.kind];
            return (
              <li key={effect.id} className={cn('rounded border', isOpen ? 'border-border-strong bg-surface-2/60' : 'border-transparent')}>
                <div className="flex items-center gap-1 px-1 py-0.5">
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs"
                    aria-expanded={isOpen}
                    onClick={() => onOpenEffect(isOpen ? null : effect.id)}
                  >
                    {isOpen ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-text-2" aria-hidden /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-text-2" aria-hidden />}
                    {'color' in effect ? <span className="h-3 w-3 shrink-0 rounded-sm border border-border-strong" style={{ background: effect.color }} aria-hidden /> : <span className="h-3 w-3 shrink-0" aria-hidden />}
                    <span className={cn('truncate', !effect.isVisible && 'text-text-3')}>{label}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={effect.isVisible ? `Hide ${lower(effect.kind)}` : `Show ${lower(effect.kind)}`}
                    aria-pressed={!effect.isVisible}
                    className="flex h-6 w-5 items-center justify-center rounded text-text-2 hover:text-text disabled:text-text-3"
                    disabled={isReadOnly}
                    onClick={() => save(replace(effect.id, { isVisible: !effect.isVisible }), `${effect.isVisible ? 'Hid' : 'Showed'} the ${lower(effect.kind)} of ${layer.name}`)}
                  >
                    {effect.isVisible ? <Eye className="h-3.5 w-3.5" aria-hidden /> : <EyeOff className="h-3.5 w-3.5" aria-hidden />}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${lower(effect.kind)}`}
                    className="flex h-6 w-5 items-center justify-center rounded text-text-2 hover:text-danger disabled:text-text-3"
                    disabled={isReadOnly}
                    onClick={() => {
                      save(
                        effects.filter((e) => e.id !== effect.id),
                        `Removed the ${lower(effect.kind)} of ${layer.name}`,
                      );
                      if (isOpen) onOpenEffect(null);
                    }}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </div>
                {isOpen && (
                  <div className="space-y-1.5 px-2 pb-2">
                    <p className="text-[11px] text-text-2">{EFFECT_HELP[effect.kind]}</p>
                    {'color' in effect && (
                      <ColorField
                        id={`effect-${effect.id}-color`}
                        label="Color"
                        value={effect.color.toLowerCase()}
                        disabled={isReadOnly}
                        onCommit={(v) => save(replace(effect.id, { color: v.toUpperCase() }), `Set the ${lower(effect.kind)} color of ${layer.name} to ${v}`)}
                      />
                    )}
                    {effect.kind === 'extrude' && (
                      <ExtrudeColors effect={effect} fill={fillOf(layer)} isReadOnly={isReadOnly} onSave={(changes, summary) => save(replace(effect.id, changes), `${summary} of ${layer.name}`)} />
                    )}
                    {(SLIDERS[effect.kind] as Array<Slider<LayerEffect>>).map((s) => {
                      const key = String(s.key);
                      const stored = valueOf(effect, key);
                      const shown = s.percent ? Math.round(stored * 100) : stored;
                      const toStored = (v: number) => (s.percent ? v / 100 : v);
                      return (
                        <SliderField
                          key={key}
                          id={`effect-${effect.id}-${key}`}
                          label={s.label}
                          value={shown}
                          min={s.min}
                          max={s.max}
                          disabled={isReadOnly}
                          onLive={(v) => onLive(v === null ? null : { effects: replace(effect.id, { [key]: toStored(v) }) })}
                          onCommit={(v) => save(replace(effect.id, { [key]: toStored(v) }), `Set the ${lower(effect.kind)} ${s.label.toLowerCase()} of ${layer.name} to ${v}${s.percent ? '%' : ''}`)}
                        />
                      );
                    })}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The 3D depth's shades: a darker shade of the fill in one click, and an optional second shade for the far end. */
function ExtrudeColors({
  effect,
  fill,
  isReadOnly,
  onSave,
}: {
  effect: Extract<LayerEffect, { kind: 'extrude' }>;
  fill: string | null;
  isReadOnly: boolean;
  onSave: (changes: Partial<LayerEffect>, summary: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1">
        {fill && (
          <Button size="sm" variant="ghost" disabled={isReadOnly} onClick={() => onSave({ color: darkerShade(fill) }, 'Set the 3D depth to a darker shade of the fill')}>
            Darker shade of the fill
          </Button>
        )}
        {effect.farColor ? (
          <Button size="sm" variant="ghost" disabled={isReadOnly} onClick={() => onSave({ farColor: undefined }, 'Removed the second shade of the 3D depth')}>
            Remove second shade
          </Button>
        ) : (
          <Button size="sm" variant="ghost" disabled={isReadOnly} onClick={() => onSave({ farColor: darkerShade(effect.color, 0.5) }, 'Added a second shade to the 3D depth')}>
            Add second shade
          </Button>
        )}
      </div>
      {effect.farColor && (
        <ColorField
          id={`effect-${effect.id}-far-color`}
          label="Far end"
          value={effect.farColor.toLowerCase()}
          disabled={isReadOnly}
          onCommit={(v) => onSave({ farColor: v.toUpperCase() }, `Set the far shade of the 3D depth to ${v}`)}
        />
      )}
    </div>
  );
}
