import { CANVAS_HEIGHT, CANVAS_WIDTH, type DesignDocument } from '@thumbdesk/shared';
import { Clock, ListPlus, Play } from 'lucide-react';
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { fileUrl } from '@/lib/api';
import { cn } from '@/lib/cn';
import { DocumentView } from '@/canvas/document-view';
import { Card } from '@/components/ui/card';
import { Segmented } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { Skeleton } from '@/components/ui/feedback';
import { checkPlacement, DEVICE_LABEL, overlayZones, PLACEMENTS, type Box, type Device, type Placement, type PlacementCheck } from './placements';
import type { ThumbnailFacts } from './use-thumbnail-facts';

type Theme = 'dark' | 'light';
/** YouTube's own page colours, so the picture is judged against what viewers see around it. */
const THEME: Record<Theme, { page: string; text: string; sub: string; chip: string; bubble: string }> = {
  dark: { page: '#0f0f0f', text: '#f1f1f1', sub: '#aaaaaa', chip: '#272727', bubble: '#272727' },
  light: { page: '#ffffff', text: '#0f0f0f', sub: '#606060', chip: '#f2f2f2', bubble: '#f0f0f0' },
};

export type FeedReference = { id: string; fileId: string; label: string; source: string };
type Options = { isWatched: boolean; isHovered: boolean; isBlurred: boolean; isGray: boolean };

function px(box: Box, ratio: number): CSSProperties {
  return { left: box.left * ratio, top: box.top * ratio, width: (box.right - box.left) * ratio, height: (box.bottom - box.top) * ratio };
}

/** The picture at one placement with what YouTube paints over it there. */
function Thumb({ doc, placement, options, title, channel }: { doc: DesignDocument | null; placement: Placement; options: Options; title: string; channel: string }) {
  const width = placement.width;
  const ratio = width / CANVAS_WIDTH;
  const zones = overlayZones(placement, options);
  const radius = placement.width >= 300 && placement.layout !== 'embed' ? 12 : placement.layout === 'embed' ? 0 : 8;
  return (
    <div className="relative shrink-0 overflow-hidden" style={{ width, height: Math.round(CANVAS_HEIGHT * ratio), borderRadius: radius }}>
      <div style={{ filter: options.isGray ? 'grayscale(1)' : undefined }}>
        <DocumentView document={doc} width={width} blur={options.isBlurred ? Math.max(1.5, width / 110) : 0} className="rounded-none" ariaLabel={`Thumbnail in ${DEVICE_LABEL[placement.device]} · ${placement.label}`} />
      </div>
      {zones.map((z) => {
        const style = px(z.box, ratio);
        if (z.label === 'Duration badge') {
          return (
            <span key={z.label} className="num absolute flex items-center justify-center rounded bg-black/80 font-medium text-white" style={{ ...style, fontSize: Math.max(9, style.height as number * 0.6) }}>
              12:48
            </span>
          );
        }
        if (z.label === 'Watched bar') return <span key={z.label} className="absolute bg-[#ff0033]" style={{ ...style, width: (style.width as number) * 0.6 }} />;
        if (z.label === 'Watch later and queue buttons') {
          return (
            <span key={z.label} className="absolute flex flex-col justify-between" style={style}>
              {[Clock, ListPlus].map((Icon, i) => (
                <span key={i} className="flex aspect-square w-full items-center justify-center rounded bg-black/80 text-white">
                  <Icon className="h-1/2 w-1/2" aria-hidden />
                </span>
              ))}
            </span>
          );
        }
        if (z.label === 'Play button') {
          return (
            <span key={z.label} className="absolute flex items-center justify-center rounded-[14px] bg-[#ff0033]" style={style}>
              <Play className="h-1/2 w-1/2 fill-white text-white" aria-hidden />
            </span>
          );
        }
        if (z.label === 'Title bar') {
          return (
            <span key={z.label} className="absolute flex items-center gap-2 bg-gradient-to-b from-black/75 to-transparent px-3 text-white" style={style}>
              <span className="h-7 w-7 shrink-0 rounded-full bg-white/25" aria-hidden />
              <span className="truncate text-sm">{title || 'Untitled video'}</span>
            </span>
          );
        }
        return (
          <span key={z.label} className="absolute flex items-center justify-center rounded-full bg-black/80 text-[13px] font-medium text-white" style={style}>
            Watch on YouTube
          </span>
        );
      })}
      {placement.layout === 'tv' && <span className="pointer-events-none absolute inset-0 rounded-[8px] ring-[3px] ring-inset ring-white" aria-hidden />}
      <span className="sr-only">{channel}</span>
    </div>
  );
}

/** The title and channel lines that sit next to the picture at one placement. */
function Meta({ placement, theme, title, channel }: { placement: Placement; theme: Theme; title: string; channel: string }) {
  const t = THEME[theme];
  const big = placement.layout === 'card' || placement.layout === 'tv';
  return (
    <div className={cn('flex min-w-0 gap-2.5', big ? 'mt-2.5' : '')}>
      {placement.layout === 'card' && <span className="h-9 w-9 shrink-0 rounded-full" style={{ background: t.chip }} aria-hidden />}
      <div className="min-w-0">
        <p className={cn('line-clamp-2 font-medium leading-snug', placement.layout === 'tv' ? 'text-base' : big ? 'text-sm' : 'text-[13px]')} style={{ color: t.text }}>
          {title || 'Untitled video'}
        </p>
        <p className="mt-0.5 truncate text-xs" style={{ color: t.sub }}>
          {channel} · 12K views · 2 days ago
        </p>
      </div>
    </div>
  );
}

function Surface({ theme, children }: { theme: Theme; children: ReactNode }) {
  return (
    <div className="rounded p-3" style={{ background: THEME[theme].page }}>
      {children}
    </div>
  );
}

function PlacementStatus({ check, facts }: { check: PlacementCheck; facts: ThumbnailFacts | null }) {
  if (!facts) return <StatusDot tone="muted" label="Checking…" className="text-[11px] text-text-2" />;
  const letter =
    check.mainLetterPx === null ? (
      <StatusDot tone="muted" label="No text" className="text-[11px] text-text-2" />
    ) : (
      <StatusDot
        tone={check.letter === 'good' ? 'success' : check.letter === 'warn' ? 'warning' : 'danger'}
        label={`Text ${check.mainLetterPx} px${check.letter === 'good' ? ' · reads' : check.letter === 'warn' ? ' · small' : ' · too small'}`}
        className="text-[11px] text-text-2"
      />
    );
  const first = check.covered[0];
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-0.5">
      {letter}
      {first && <StatusDot tone="danger" label={`${first.layer} under ${first.by.toLowerCase()}${check.covered.length > 1 ? ` · +${check.covered.length - 1}` : ''}`} className="text-[11px] text-text-2" />}
    </div>
  );
}

function PlacementTile({ placement, doc, theme, options, check, facts, title, channel }: { placement: Placement; doc: DesignDocument | null; theme: Theme; options: Options; check: PlacementCheck; facts: ThumbnailFacts | null; title: string; channel: string }) {
  const t = THEME[theme];
  const thumb = <Thumb doc={doc} placement={placement} options={options} title={title} channel={channel} />;
  let body: ReactNode;
  if (placement.layout === 'row') {
    body = (
      <div className="flex gap-2.5" style={{ width: placement.width + 190 }}>
        {thumb}
        <Meta placement={placement} theme={theme} title={title} channel={channel} />
      </div>
    );
  } else if (placement.layout === 'link') {
    body = (
      <div className="overflow-hidden rounded-xl" style={{ width: placement.width, background: t.bubble }}>
        {thumb}
        <div className="px-2.5 py-2">
          <p className="text-[11px] uppercase" style={{ color: t.sub }}>
            youtube.com
          </p>
          <p className="line-clamp-2 text-[13px] font-semibold" style={{ color: t.text }}>
            {title || 'Untitled video'}
          </p>
        </div>
      </div>
    );
  } else {
    body = (
      <div style={{ width: placement.width }}>
        {thumb}
        {placement.layout !== 'embed' && <Meta placement={placement} theme={theme} title={title} channel={channel} />}
      </div>
    );
  }
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1.5">
        <p className="text-xs font-medium">
          {DEVICE_LABEL[placement.device]} · {placement.label} <span className="num font-normal text-text-3">{placement.width} px</span>
        </p>
        <p className="text-[11px] text-text-3">{placement.note}</p>
      </figcaption>
      <Surface theme={theme}>
        {body}
      </Surface>
      <div className="mt-1.5">
        <PlacementStatus check={check} facts={facts} />
      </div>
    </figure>
  );
}

/** Yours among the topic's reference thumbnails, as a home grid: does it stand out? */
function FeedTest({ doc, theme, options, references, title, channel }: { doc: DesignDocument | null; theme: Theme; options: Options; references: FeedReference[]; title: string; channel: string }) {
  const t = THEME[theme];
  const cardWidth = 250;
  const items = references.slice(0, 7);
  // Yours goes second, where a viewer's eye lands after the first card.
  const order: Array<FeedReference | null> = [...items.slice(0, 1), null, ...items.slice(1)];
  const filter = [options.isGray ? 'grayscale(1)' : '', options.isBlurred ? 'blur(2.2px)' : ''].join(' ').trim() || undefined;
  const placement: Placement = { id: 'feed', device: 'desktop', label: 'Home grid', width: cardWidth, layout: 'card', overlays: ['duration'], note: '' };
  return (
    <div className="rounded p-4" style={{ background: t.page }}>
      <div className="grid gap-x-4 gap-y-5" style={{ gridTemplateColumns: `repeat(auto-fill, ${cardWidth}px)` }}>
        {order.map((r) =>
          r === null ? (
            <div key="yours">
              <Thumb doc={doc} placement={placement} options={{ ...options, isWatched: false, isHovered: false }} title={title} channel={channel} />
              <Meta placement={placement} theme={theme} title={title} channel={channel} />
            </div>
          ) : (
            <div key={r.id}>
              <div className="relative aspect-video overflow-hidden rounded-[8px]" style={{ width: cardWidth }}>
                <img src={fileUrl(r.fileId)} alt={r.label} className="h-full w-full object-cover" style={{ filter }} loading="lazy" />
                <span className="num absolute bottom-1 right-1 rounded bg-black/80 px-1 text-[11px] font-medium text-white">9:12</span>
              </div>
              <Meta placement={placement} theme={theme} title={r.label} channel={r.source} />
            </div>
          ),
        )}
      </div>
    </div>
  );
}

const DEVICE_FILTERS: Array<{ value: Device | 'all'; label: string }> = [
  { value: 'all', label: 'All places' },
  { value: 'phone', label: 'Phone' },
  { value: 'desktop', label: 'Desktop' },
  { value: 'tv', label: 'TV' },
  { value: 'outside', label: 'Outside YouTube' },
];

function Toggle({ isOn, onChange, children }: { isOn: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={isOn} onClick={() => onChange(!isOn)} className={cn('h-8 rounded border px-2.5 text-xs', isOn ? 'border-accent bg-accent-soft text-accent' : 'border-border-strong text-text-2 hover:text-text')}>
      {children}
    </button>
  );
}

/** The thumbnail in every place YouTube and others show it, at the size it is drawn there. */
export function YoutubePlacements({ document: doc, facts, title, channel, references }: { document: DesignDocument | null; facts: ThumbnailFacts | null; title: string; channel: string; references: FeedReference[] }) {
  const [device, setDevice] = useState<Device | 'all'>('all');
  const [theme, setTheme] = useState<Theme>('dark');
  const [isWatched, setIsWatched] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isBlurred, setIsBlurred] = useState(false);
  const [isGray, setIsGray] = useState(false);
  const [isFeed, setIsFeed] = useState(false);
  const options = { isWatched, isHovered, isBlurred, isGray };

  const checks = useMemo(() => new Map(PLACEMENTS.map((p) => [p.id, checkPlacement(p, facts?.texts ?? [], { isWatched, isHovered })])), [facts, isWatched, isHovered]);
  const shown = PLACEMENTS.filter((p) => device === 'all' || p.device === device);
  const readable = shown.filter((p) => checks.get(p.id)?.letter === 'good').length;
  const covered = shown.filter((p) => (checks.get(p.id)?.covered.length ?? 0) > 0).length;
  const hasText = Boolean(facts && facts.texts.length > 0);

  return (
    <Card>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Where viewers see it</h2>
          <p className="max-w-3xl text-xs text-text-2">
            Thumbnail ở cỡ thật tại {PLACEMENTS.length} chỗ hiển thị, có lớp YouTube vẽ đè lên (thời lượng, thanh đã xem, nút xem sau, nút phát). Cỡ là gần đúng vì YouTube đổi bố cục theo cửa sổ và theo thời gian.
          </p>
        </div>
        {facts ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {hasText ? (
              <StatusDot tone={readable === shown.length ? 'success' : readable === 0 ? 'danger' : 'warning'} label={`Text reads at ${readable} of ${shown.length} places`} />
            ) : (
              <StatusDot tone="muted" label="No text to check" />
            )}
            <StatusDot tone={covered === 0 ? 'success' : 'danger'} label={covered === 0 ? 'No text under overlays' : `Text under overlays at ${covered} places`} />
          </div>
        ) : (
          <Skeleton className="h-4 w-56" />
        )}
      </header>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Segmented ariaLabel="Device" value={device} onChange={setDevice} options={DEVICE_FILTERS} />
        <Segmented
          ariaLabel="YouTube theme"
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'dark', label: 'Dark theme' },
            { value: 'light', label: 'Light theme' },
          ]}
        />
        <Toggle isOn={isWatched} onChange={setIsWatched}>
          Watched bar
        </Toggle>
        <Toggle isOn={isHovered} onChange={setIsHovered}>
          Hover buttons
        </Toggle>
        <Toggle isOn={isBlurred} onChange={setIsBlurred}>
          Blur test
        </Toggle>
        <Toggle isOn={isGray} onChange={setIsGray}>
          Grayscale
        </Toggle>
        <Toggle isOn={isFeed} onChange={setIsFeed}>
          Among references
        </Toggle>
      </div>
      <p className="mt-2 text-[11px] text-text-3">
        {isFeed
          ? 'Thumbnail của bạn đứng thứ hai giữa các ảnh tham chiếu của chủ đề. Bạn nhìn lướt 1 giây: mắt có dừng ở ảnh của bạn không.'
          : isBlurred
            ? 'Làm mờ như khi lướt nhanh: vẫn nhận ra chủ thể và chữ thì thumbnail đủ rõ.'
            : isGray
              ? 'Ảnh xám cho thấy độ tương phản sáng tối, giống người mù màu nhìn. Chữ và chủ thể vẫn tách nền là đạt.'
              : 'Bật Watched bar và Hover buttons để xem chữ có bị che khi người xem đã xem dở hoặc rê chuột.'}
      </p>

      {isFeed && (
        <div className="mt-3">
          {references.length === 0 ? (
            <p className="rounded border border-dashed border-border-strong p-4 text-xs text-text-2">Chưa có ảnh tham chiếu để xếp cạnh. Bạn thêm ảnh tham chiếu cho chủ đề ở bước Resources.</p>
          ) : (
            <FeedTest doc={doc} theme={theme} options={options} references={references} title={title} channel={channel} />
          )}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-start gap-x-6 gap-y-5">
        {shown.map((p) => (
          <PlacementTile key={p.id} placement={p} doc={doc} theme={theme} options={options} check={checks.get(p.id) ?? { mainLetterPx: null, letter: null, covered: [] }} facts={facts} title={title} channel={channel} />
        ))}
      </div>
    </Card>
  );
}
