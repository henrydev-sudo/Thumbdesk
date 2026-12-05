import { CANVAS_HEIGHT, CANVAS_WIDTH, type DesignDocument } from '@thumbdesk/shared';
import { Clock, ListPlus, Play } from 'lucide-react';
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { DocumentView } from '@/canvas/document-view';
import { Card } from '@/components/ui/card';
import { Segmented } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { COLOR_BLINDNESS, type ColorBlindness } from './pixel-checks';
import { ToggleButton } from './toggle-button';
import { checkPlacement, DEVICE_LABEL, overlayZones, PLACEMENTS, type Box, type Device, type Placement, type PlacementCheck } from './placements';
import type { ThumbnailFacts } from './use-thumbnail-facts';

type Theme = 'dark' | 'light';
type Look = 'normal' | 'blur' | 'gray' | ColorBlindness;

/** CSS filter per look; the colour-blind ones point at the SVG filters below. */
const LOOK_FILTER: Record<Look, string | undefined> = {
  normal: undefined,
  blur: undefined,
  gray: 'grayscale(1)',
  protanopia: 'url(#cvd-protanopia)',
  deuteranopia: 'url(#cvd-deuteranopia)',
  tritanopia: 'url(#cvd-tritanopia)',
};

/** SVG colour matrices for the colour-blind looks, in linear RGB like the pixel check. */
function ColorBlindFilters() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden focusable="false">
      <defs>
        {(Object.keys(COLOR_BLINDNESS) as ColorBlindness[]).map((k) => {
          const m = COLOR_BLINDNESS[k].matrix;
          const row = (i: number) => `${m[i * 3]} ${m[i * 3 + 1]} ${m[i * 3 + 2]} 0 0`;
          return (
            <filter key={k} id={`cvd-${k}`} colorInterpolationFilters="linearRGB">
              <feColorMatrix type="matrix" values={`${row(0)} ${row(1)} ${row(2)} 0 0 0 1 0`} />
            </filter>
          );
        })}
      </defs>
    </svg>
  );
}
/** YouTube's own page colours, so the picture is judged against what viewers see around it. */
const THEME: Record<Theme, { page: string; text: string; sub: string; chip: string; bubble: string }> = {
  dark: { page: '#0f0f0f', text: '#f1f1f1', sub: '#aaaaaa', chip: '#272727', bubble: '#272727' },
  light: { page: '#ffffff', text: '#0f0f0f', sub: '#606060', chip: '#f2f2f2', bubble: '#f0f0f0' },
};

/** A topic reference picture placed in the feed test. */
export type FeedReference = { id: string; fileId: string; label: string; source: string };
type Options = { isWatched: boolean; isHovered: boolean; isBlurred: boolean; look: Look };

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
    <div className="relative shrink-0 overflow-hidden" style={{ width, height: Math.round(CANVAS_HEIGHT * ratio), borderRadius: radius, filter: LOOK_FILTER[options.look] }}>
      <div>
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
        <p className="text-xs font-medium" title={placement.note}>
          {placement.label} <span className="num font-normal text-text-3">{placement.width} px</span>
        </p>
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

const DEVICES: Array<{ value: Device; label: string }> = [
  { value: 'phone', label: 'Phone' },
  { value: 'desktop', label: 'Desktop' },
  { value: 'tv', label: 'TV' },
  { value: 'outside', label: 'Outside YouTube' },
];


const LOOK_HINT: Record<Look, string> = {
  normal: 'Cỡ là gần đúng vì YouTube đổi bố cục theo cửa sổ và theo thời gian.',
  blur: 'Làm mờ như khi lướt nhanh: vẫn nhận ra chủ thể và chữ thì thumbnail đủ rõ.',
  gray: 'Ảnh xám chỉ còn sáng tối: chữ và chủ thể vẫn tách nền là đạt.',
  protanopia: 'Mù màu đỏ (protanopia), khoảng 1% nam giới: đỏ thành nâu tối, dễ lẫn với xanh lá và nâu.',
  deuteranopia: 'Mù màu xanh lá (deuteranopia và dạng nhẹ), khoảng 6% nam giới: đỏ, cam, xanh lá thành cùng một tông vàng nâu.',
  tritanopia: 'Mù màu xanh dương (tritanopia), rất hiếm: xanh dương lẫn với xanh lá, vàng ngả hồng.',
};

/** The thumbnail in every place YouTube and others show it, at the size it is drawn there. */
export function YoutubePlacements({ document: doc, facts, title, channel }: { document: DesignDocument | null; facts: ThumbnailFacts | null; title: string; channel: string }) {
  const [device, setDevice] = useState<Device>('phone');
  const [theme, setTheme] = useState<Theme>('dark');
  const [look, setLook] = useState<Look>('normal');
  const [hasOverlays, setHasOverlays] = useState(false);
  const options = { isWatched: hasOverlays, isHovered: hasOverlays, isBlurred: look === 'blur', look };

  const checks = useMemo(() => new Map(PLACEMENTS.map((p) => [p.id, checkPlacement(p, facts?.texts ?? [], { isWatched: hasOverlays, isHovered: hasOverlays })])), [facts, hasOverlays]);
  const shown = PLACEMENTS.filter((p) => p.device === device);
  const countOf = (d: Device) => PLACEMENTS.filter((p) => p.device === d && (checks.get(p.id)?.letter === 'bad' || checks.get(p.id)?.letter === 'warn' || (checks.get(p.id)?.covered.length ?? 0) > 0)).length;

  return (
    <Card>
      <ColorBlindFilters />
      <h2 className="text-lg font-semibold">Where viewers see it</h2>
      <p className="text-xs text-text-2">Thumbnail ở cỡ thật tại {PLACEMENTS.length} chỗ hiển thị, có các lớp YouTube vẽ đè lên. Dưới mỗi ảnh là cỡ chữ trên màn hình và chữ nào bị che.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Segmented ariaLabel="Device" value={device} onChange={setDevice} options={DEVICES.map((d) => ({ value: d.value, label: facts && countOf(d.value) > 0 ? `${d.label} · ${countOf(d.value)}` : d.label }))} />
        <Segmented
          ariaLabel="YouTube theme"
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'dark', label: 'Dark' },
            { value: 'light', label: 'Light' },
          ]}
        />
        <Segmented
          ariaLabel="View"
          value={look}
          onChange={setLook}
          options={[
            { value: 'normal', label: 'Normal' },
            { value: 'blur', label: 'Blur' },
            { value: 'gray', label: 'Grayscale' },
            ...(Object.keys(COLOR_BLINDNESS) as ColorBlindness[]).map((k) => ({ value: k, label: COLOR_BLINDNESS[k].label })),
          ]}
        />
        <ToggleButton isOn={hasOverlays} onChange={setHasOverlays}>
          Watched and hover
        </ToggleButton>
      </div>
      <p className="mt-1.5 text-[11px] text-text-3">{LOOK_HINT[look]} Số cạnh tên thiết bị là số chỗ có chữ nhỏ hoặc bị che.</p>

      <div className="mt-4 flex flex-wrap items-start gap-x-6 gap-y-5">
        {shown.map((p) => (
          <PlacementTile key={p.id} placement={p} doc={doc} theme={theme} options={options} check={checks.get(p.id) ?? { mainLetterPx: null, letter: null, covered: [] }} facts={facts} title={title} channel={channel} />
        ))}
      </div>
    </Card>
  );
}
