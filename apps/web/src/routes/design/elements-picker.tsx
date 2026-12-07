import {
  EMOJI_ELEMENTS,
  EMOJI_PARTS,
  EMOJI_VIEW_BOX,
  ICON_ELEMENTS,
  ICON_PATHS,
  ICON_VIEW_BOX,
  LABEL_PRESETS,
  searchElements,
  searchKey,
  type ElementGlyph,
  type ElementKind,
  type LabelPreset,
} from '@thumbdesk/shared';
import { Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';

type Tab = ElementKind | 'label';

const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'icon', label: 'Icons' },
  { id: 'emoji', label: 'Emoji' },
  { id: 'label', label: 'Labels' },
];

const RECENT_KEY = 'thumbdesk.recentElements';
const MAX_RECENT = 16;

function readRecent(): string[] {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/** Puts the recently used ones first, most recent first; the rest keep their order. */
function recentFirst<T>(items: T[], keyOf: (item: T) => string, recent: string[]): T[] {
  const rank = (item: T) => {
    const i = recent.indexOf(keyOf(item));
    return i === -1 ? recent.length : i;
  };
  return items.map((item, i) => ({ item, i })).sort((a, b) => rank(a.item) - rank(b.item) || a.i - b.i).map((x) => x.item);
}

function GlyphPicture({ glyph }: { glyph: ElementGlyph }) {
  if (glyph.kind === 'icon') {
    return (
      <svg viewBox={`0 0 ${ICON_VIEW_BOX} ${ICON_VIEW_BOX}`} className="h-7 w-7" aria-hidden>
        <path d={ICON_PATHS[glyph.id]} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox={`0 0 ${EMOJI_VIEW_BOX} ${EMOJI_VIEW_BOX}`} className="h-7 w-7" aria-hidden>
      {(EMOJI_PARTS[glyph.id] ?? []).map((p, i) => (
        <path key={i} d={p.d} fill={p.fill} fillRule={p.rule} />
      ))}
    </svg>
  );
}

function LabelPicture({ preset }: { preset: LabelPreset }) {
  return (
    <span
      className="inline-block px-1.5 py-0.5 text-sm leading-none"
      style={{
        background: preset.fill,
        color: preset.textColor,
        transform: `rotate(${preset.rotation}deg)`,
        clipPath: preset.box === 'tag' ? 'polygon(0 50%, 18% 0, 100% 0, 100% 100%, 18% 100%)' : undefined,
        paddingLeft: preset.box === 'tag' ? '0.9rem' : undefined,
        fontFamily: 'Anton, sans-serif',
      }}
    >
      {preset.text}
    </span>
  );
}

/**
 * Ready-made elements (docs/12 #7): icons, emoji and labels, searchable in English and
 * Vietnamese, recently used first. Picking one adds it to the middle of the design as
 * ordinary layers; the user moves and edits it from there.
 */
export function ElementsPicker({
  isDisabled,
  onPickGlyph,
  onPickLabel,
  onClose,
}: {
  isDisabled: boolean;
  onPickGlyph: (kind: ElementKind, id: string) => void;
  onPickLabel: (preset: LabelPreset) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>('icon');
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>(readRecent);

  const remember = (key: string) => {
    const next = [key, ...recent.filter((k) => k !== key)].slice(0, MAX_RECENT);
    setRecent(next);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  };

  const glyphs = useMemo(() => {
    if (tab === 'label') return [];
    const found = searchElements(tab === 'icon' ? ICON_ELEMENTS : EMOJI_ELEMENTS, query);
    return recentFirst(found, (g) => `${g.kind}:${g.id}`, recent);
  }, [tab, query, recent]);
  const labels = useMemo(() => {
    const key = searchKey(query);
    const found = LABEL_PRESETS.filter((p) => !key || searchKey(`${p.text} ${p.id} ${p.vi}`).includes(key));
    return recentFirst(found, (p) => `label:${p.id}`, recent);
  }, [query, recent]);
  const count = tab === 'label' ? labels.length : glyphs.length;

  return (
    <section aria-label="Elements" className="scrollbar-thin absolute left-3 top-3 z-10 max-h-[calc(100%-24px)] w-[316px] overflow-y-auto rounded-card border border-border-strong bg-surface p-3 shadow-lg">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Elements</h2>
          <p className="text-xs text-text-2">Bấm để thêm vào giữa thiết kế. Biểu tượng đổi được màu, nét và cỡ; nhãn là hộp và chữ sửa được.</p>
        </div>
        <Button size="icon-sm" variant="ghost" aria-label="Close the elements panel" onClick={onClose}>
          <X className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </div>
      <div className="mt-2 flex gap-1" role="tablist" aria-label="Kind of element">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn('h-7 flex-1 rounded border text-xs', tab === t.id ? 'border-accent bg-accent-soft text-accent' : 'border-border-strong text-text-2 hover:bg-surface-2 hover:text-text')}
          >
            {t.label}
          </button>
        ))}
      </div>
      <label className="mt-2 flex h-8 items-center gap-1.5 rounded border border-border-strong bg-surface-2 px-2 text-xs">
        <Search className="h-3.5 w-3.5 text-text-3" aria-hidden />
        <input
          type="search"
          aria-label="Search elements"
          placeholder="Search, e.g. fire or lửa"
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-text-3"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {count === 0 ? (
        <div className="mt-3 text-xs text-text-2">
          <p>Không có mục nào khớp "{query}". Bạn thử từ khác, tiếng Anh hoặc tiếng Việt.</p>
          <Button size="sm" variant="ghost" className="mt-1" onClick={() => setQuery('')}>
            Clear search
          </Button>
        </div>
      ) : tab === 'label' ? (
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          {labels.map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={isDisabled}
              title={p.vi}
              aria-label={`Add label ${p.text}`}
              onClick={() => {
                remember(`label:${p.id}`);
                onPickLabel(p);
              }}
              className="flex h-12 items-center justify-center rounded border border-border-strong hover:border-accent disabled:cursor-not-allowed disabled:opacity-50"
            >
              <LabelPicture preset={p} />
            </button>
          ))}
        </div>
      ) : (
        <div className="mt-2 grid grid-cols-6 gap-1">
          {glyphs.map((g) => (
            <button
              key={g.id}
              type="button"
              disabled={isDisabled}
              title={`${g.label} · ${g.vi}`}
              aria-label={`Add ${g.kind} ${g.label}`}
              onClick={() => {
                remember(`${g.kind}:${g.id}`);
                onPickGlyph(g.kind, g.id);
              }}
              className="flex h-11 items-center justify-center rounded border border-transparent text-text hover:border-accent hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <GlyphPicture glyph={g} />
            </button>
          ))}
        </div>
      )}
      {tab === 'emoji' && <p className="mt-2 text-[11px] text-text-3">Emoji: Twemoji, Twitter, Inc và cộng sự, giấy phép CC-BY 4.0. Hồ sơ quyền sở hữu khi xuất sẽ ghi nguồn này.</p>}
      {tab === 'icon' && <p className="mt-2 text-[11px] text-text-3">Biểu tượng: Lucide, giấy phép ISC.</p>}
    </section>
  );
}
