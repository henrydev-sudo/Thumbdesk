import { fontLabel, textStyleChanges, textStyleOf, TEXT_STYLE_CASES, type ChannelTextStyle, type DocumentPatch, type TextLayer, type TextStyleCase } from '@thumbdesk/shared';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { StatusDot } from '@/components/ui/status';
import { useFontCss } from '@/components/font-select';
import { useChannelTextStyles, useRemoveChannelTextStyle, useSaveChannelTextStyle } from '@/data/use-channel-text-styles';
import { useOrgFonts } from '@/data/use-org-fonts';
import { errorMessage } from '@/lib/api';

const CASE_LABELS: Record<TextStyleCase, string> = { as_typed: 'As typed', upper: 'ALL CAPITALS', lower: 'lowercase' };

/** The case the letters of a layer are in now, to start the saved style from. */
function caseOf(text: string): TextStyleCase {
  if (text === text.toLocaleUpperCase('vi') && text !== text.toLocaleLowerCase('vi')) return 'upper';
  if (text === text.toLocaleLowerCase('vi') && text !== text.toLocaleUpperCase('vi')) return 'lower';
  return 'as_typed';
}

/** One saved style: a sample in its own font and colours, applied with one click. */
function StyleRow({ style, layer, isReadOnly, onApply, onRemove, isRemoving }: { style: ChannelTextStyle; layer: TextLayer; isReadOnly: boolean; onApply: () => void; onRemove: () => void; isRemoving: boolean }) {
  const font = useFontCss(style.style.fontFamily);
  const orgFonts = useOrgFonts().data ?? [];
  const isSame = textStyleChanges(style.style, layer) === null;
  const s = style.style;
  return (
    <li className="flex items-center gap-1">
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-2 rounded border border-border px-1.5 py-1 text-left hover:border-border-strong hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={isReadOnly || isSame}
        title={isSame ? 'Layer này đã đúng kiểu chữ này.' : `Áp kiểu "${style.name}" cho layer này: font ${fontLabel(s.fontFamily, orgFonts)}, màu, viền, bóng và hiệu ứng.`}
        onClick={onApply}
      >
        <span
          className="flex h-7 w-14 shrink-0 items-center justify-center overflow-hidden rounded-sm"
          style={{ background: '#222222', fontFamily: font, color: s.fill, WebkitTextStroke: s.strokeWidth ? `${Math.min(3, s.strokeWidth / 3)}px ${s.strokeColor}` : undefined, paintOrder: 'stroke fill', fontSize: 15, fontStyle: s.italic ? 'italic' : undefined }}
          aria-hidden
        >
          {s.textCase === 'lower' ? 'aă' : 'AĂ'}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs">{style.name}</span>
          <span className="block truncate text-[11px] text-text-3">{fontLabel(s.fontFamily, orgFonts)}</span>
        </span>
        {isSame && <StatusDot tone="success" label="In use" />}
      </button>
      <button
        type="button"
        aria-label={`Remove text style ${style.name}`}
        className="flex h-7 w-6 items-center justify-center rounded text-text-2 hover:text-danger disabled:text-text-3"
        disabled={isRemoving}
        title="Xoá kiểu chữ khỏi kênh. Chữ đã dùng kiểu này giữ nguyên."
        onClick={onRemove}
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </li>
  );
}

/**
 * The channel's text styles (docs/12 #8) in Properties of a text layer: apply one in one click
 * (one edit, recorded as the person's), save this layer's look as a new one, remove one.
 */
export function TextStylesSection({ layer, channelId, onEdit, isReadOnly }: { layer: TextLayer; channelId: string; onEdit: (patch: DocumentPatch, summary: string) => void; isReadOnly: boolean }) {
  const styles = useChannelTextStyles(channelId);
  const save = useSaveChannelTextStyle(channelId);
  const remove = useRemoveChannelTextStyle(channelId);
  const [draft, setDraft] = useState<{ name: string; textCase: TextStyleCase } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const apply = (style: ChannelTextStyle) => {
    const changes = textStyleChanges(style.style, layer);
    if (changes) onEdit([{ op: 'updateLayer', layerId: layer.id, changes }], `Applied text style ${style.name} to ${layer.name}`);
  };
  const submit = () => {
    if (!draft || draft.name.trim() === '') return;
    setProblem(null);
    save.mutate({ name: draft.name.trim(), style: textStyleOf(layer, draft.textCase) }, { onSuccess: () => setDraft(null), onError: (error) => setProblem(errorMessage(error)) });
  };

  return (
    <section className="space-y-1.5 border-t border-border pt-2" aria-label="Text styles">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-text-2">Channel text styles</p>
        {!draft && (
          <Button size="sm" variant="ghost" disabled={isReadOnly} onClick={() => setDraft({ name: '', textCase: caseOf(layer.text) })} title="Lưu font, màu, viền, bóng, hiệu ứng, giãn chữ, nghiêng và kiểu chữ hoa của layer này thành kiểu chữ của kênh.">
            <Plus className="h-3.5 w-3.5" aria-hidden />
            Save this style
          </Button>
        )}
      </div>
      {draft && (
        <form
          className="space-y-1.5 rounded border border-border-strong p-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <input
            aria-label="Style name"
            autoFocus
            maxLength={60}
            value={draft.name}
            placeholder="Ví dụ: Tiêu đề vàng viền đen"
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            className="h-7 w-full rounded border border-border-strong bg-surface-2 px-2 text-xs placeholder:text-text-3"
          />
          <select aria-label="Letter case of the style" className="h-7 w-full rounded border border-border-strong bg-surface-2 px-2 text-xs" value={draft.textCase} onChange={(e) => setDraft({ ...draft, textCase: TEXT_STYLE_CASES.find((c) => c === e.target.value) ?? 'as_typed' })}>
            {TEXT_STYLE_CASES.map((c) => (
              <option key={c} value={c}>
                {CASE_LABELS[c]}
              </option>
            ))}
          </select>
          <div className="flex justify-end gap-1">
            <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" variant="outline" disabled={save.isPending || draft.name.trim() === ''}>
              {save.isPending ? 'Saving style' : 'Save style'}
            </Button>
          </div>
        </form>
      )}
      {problem && <StatusDot tone="danger" label={problem} className="text-danger" />}
      {styles.isPending ? (
        <ul className="space-y-1" aria-label="Loading text styles">
          {[0, 1].map((i) => (
            <li key={i} className="h-9 animate-pulse rounded bg-surface-2" />
          ))}
        </ul>
      ) : styles.isError ? (
        <div className="flex items-center justify-between gap-2">
          <StatusDot tone="danger" label={`Không tải được kiểu chữ: ${errorMessage(styles.error)}`} />
          <Button size="sm" variant="ghost" onClick={() => void styles.refetch()}>
            Retry
          </Button>
        </div>
      ) : styles.data.length === 0 ? (
        <p className="text-xs text-text-2">Kênh chưa có kiểu chữ. Bạn chỉnh một chữ ưng ý rồi bấm Save this style để dùng lại cho chữ khác.</p>
      ) : (
        <ul className="space-y-1" aria-label="Text styles of this channel">
          {styles.data.map((style) => (
            <StyleRow
              key={style.id}
              style={style}
              layer={layer}
              isReadOnly={isReadOnly}
              onApply={() => apply(style)}
              isRemoving={remove.isPending && remove.variables === style.id}
              onRemove={() => remove.mutate(style.id, { onError: (error) => setProblem(errorMessage(error)) })}
            />
          ))}
        </ul>
      )}
      {styles.isFetching && !styles.isPending && <StatusDot tone="muted" label="Refreshing styles" />}
    </section>
  );
}
