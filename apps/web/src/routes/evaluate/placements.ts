import { CANVAS_HEIGHT, CANVAS_WIDTH } from '@thumbdesk/shared';

/**
 * Where a thumbnail is shown, at the width it is drawn there (CSS pixels, approximate: YouTube
 * changes its layouts often and sizes vary with the window). Overlays are what YouTube paints
 * on top of the picture in that place.
 */
export type Device = 'phone' | 'desktop' | 'tv' | 'outside';
export type Overlay = 'duration' | 'progress' | 'hover' | 'embed';
export type Layout = 'card' | 'row' | 'embed' | 'tv' | 'link';

export type Placement = {
  id: string;
  device: Device;
  label: string;
  /** Thumbnail width in CSS pixels. */
  width: number;
  layout: Layout;
  overlays: Overlay[];
  /** One line for the user on what this place is. */
  note: string;
};

export const DEVICE_LABEL: Record<Device, string> = { phone: 'Phone app', desktop: 'Desktop', tv: 'TV app', outside: 'Outside YouTube' };

export const PLACEMENTS: Placement[] = [
  { id: 'phone-home', device: 'phone', label: 'Home feed', width: 360, layout: 'card', overlays: ['duration', 'progress'], note: 'Cả chiều ngang màn hình, chỗ có nhiều lượt hiển thị nhất.' },
  { id: 'phone-search', device: 'phone', label: 'Search results', width: 360, layout: 'card', overlays: ['duration', 'progress'], note: 'Khi người xem tìm từ khoá của video.' },
  { id: 'phone-next', device: 'phone', label: 'Up next', width: 160, layout: 'row', overlays: ['duration', 'progress'], note: 'Danh sách dưới video đang xem.' },
  { id: 'phone-library', device: 'phone', label: 'History and playlists', width: 140, layout: 'row', overlays: ['duration', 'progress'], note: 'Thư viện, lịch sử, danh sách phát.' },
  { id: 'phone-notifications', device: 'phone', label: 'Notifications', width: 112, layout: 'row', overlays: [], note: 'Thông báo video mới cho người đăng ký.' },
  { id: 'desktop-home', device: 'desktop', label: 'Home grid', width: 340, layout: 'card', overlays: ['duration', 'progress', 'hover'], note: 'Lưới trang chủ trên máy tính.' },
  { id: 'desktop-search', device: 'desktop', label: 'Search results', width: 360, layout: 'row', overlays: ['duration', 'progress', 'hover'], note: 'Kết quả tìm kiếm, tiêu đề nằm bên phải.' },
  { id: 'desktop-channel', device: 'desktop', label: 'Channel page', width: 250, layout: 'card', overlays: ['duration', 'progress', 'hover'], note: 'Tab Videos của kênh, cạnh các video khác của bạn.' },
  { id: 'desktop-sidebar', device: 'desktop', label: 'Watch next sidebar', width: 168, layout: 'row', overlays: ['duration', 'progress', 'hover'], note: 'Cột gợi ý bên phải video đang xem.' },
  { id: 'desktop-playlist', device: 'desktop', label: 'Playlist panel', width: 100, layout: 'row', overlays: ['duration'], note: 'Danh sách phát bên cạnh video.' },
  { id: 'desktop-notifications', device: 'desktop', label: 'Notifications menu', width: 86, layout: 'row', overlays: [], note: 'Menu chuông thông báo.' },
  { id: 'tv-home', device: 'tv', label: 'TV home row', width: 300, layout: 'tv', overlays: ['duration', 'progress'], note: 'Thẻ trên TV, xem từ xa khoảng 3 m; cỡ ở đây đã quy đổi theo khoảng cách.' },
  { id: 'outside-embed', device: 'outside', label: 'Embedded player', width: 480, layout: 'embed', overlays: ['embed'], note: 'Video nhúng trên web, trước khi bấm phát.' },
  { id: 'outside-google', device: 'outside', label: 'Google search', width: 168, layout: 'row', overlays: ['duration'], note: 'Kết quả video trên Google.' },
  { id: 'outside-chat', device: 'outside', label: 'Link in chat', width: 260, layout: 'link', overlays: [], note: 'Xem trước khi gửi link qua Zalo, Messenger, Facebook.' },
];

export type Box = { left: number; top: number; right: number; bottom: number };

/** A text layer as the checks see it: its bounds and its letter height, in design units. */
export type TextBox = { id: string; name: string; text: string; bounds: Box; capHeight: number };

/** Areas YouTube paints over at one placement, in design units (1280 × 720). */
export function overlayZones(placement: Pick<Placement, 'width' | 'overlays'>, options: { isWatched: boolean; isHovered: boolean }): Array<{ overlay: Overlay; label: string; box: Box }> {
  const unit = CANVAS_WIDTH / placement.width;
  const margin = (placement.width >= 300 ? 8 : 4) * unit;
  const zones: Array<{ overlay: Overlay; label: string; box: Box }> = [];
  for (const overlay of placement.overlays) {
    if (overlay === 'duration') {
      // The time badge keeps about the same size in pixels, so it covers more of a small thumbnail.
      zones.push({ overlay, label: 'Duration badge', box: { left: CANVAS_WIDTH - margin - 44 * unit, top: CANVAS_HEIGHT - margin - 20 * unit, right: CANVAS_WIDTH - margin, bottom: CANVAS_HEIGHT - margin } });
    } else if (overlay === 'progress' && options.isWatched) {
      zones.push({ overlay, label: 'Watched bar', box: { left: 0, top: CANVAS_HEIGHT - 4 * unit, right: CANVAS_WIDTH, bottom: CANVAS_HEIGHT } });
    } else if (overlay === 'hover' && options.isHovered) {
      zones.push({ overlay, label: 'Watch later and queue buttons', box: { left: CANVAS_WIDTH - margin - 28 * unit, top: margin, right: CANVAS_WIDTH - margin, bottom: margin + 62 * unit } });
    } else if (overlay === 'embed') {
      const cx = CANVAS_WIDTH / 2;
      const cy = CANVAS_HEIGHT / 2;
      zones.push({ overlay, label: 'Play button', box: { left: cx - 34 * unit, top: cy - 24 * unit, right: cx + 34 * unit, bottom: cy + 24 * unit } });
      zones.push({ overlay, label: 'Title bar', box: { left: 0, top: 0, right: CANVAS_WIDTH, bottom: 52 * unit } });
      zones.push({ overlay, label: 'Watch on YouTube button', box: { left: 12 * unit, top: CANVAS_HEIGHT - 48 * unit, right: 172 * unit, bottom: CANVAS_HEIGHT - 12 * unit } });
    }
  }
  return zones;
}

function overlapArea(a: Box, b: Box): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

export type Level = 'good' | 'warn' | 'bad';

/** Letter height on screen: at least 10 px reads at a glance, under 7 px does not. Rules of thumb. */
export function letterLevel(px: number): Level {
  return px >= 10 ? 'good' : px >= 7 ? 'warn' : 'bad';
}

export type PlacementCheck = {
  /** Height of the biggest text's capital letters on screen, in CSS pixels; null without text. */
  mainLetterPx: number | null;
  letter: Level | null;
  /** Text layers that an overlay covers by more than 5% of their box. */
  covered: Array<{ layer: string; by: string }>;
};

export function checkPlacement(placement: Pick<Placement, 'width' | 'overlays'>, texts: TextBox[], options: { isWatched: boolean; isHovered: boolean }): PlacementCheck {
  const ratio = placement.width / CANVAS_WIDTH;
  const main = texts.reduce<TextBox | null>((best, t) => (!best || t.capHeight > best.capHeight ? t : best), null);
  const mainLetterPx = main ? Math.round(main.capHeight * ratio * 10) / 10 : null;
  const covered: PlacementCheck['covered'] = [];
  for (const zone of overlayZones(placement, options)) {
    for (const t of texts) {
      const area = (t.bounds.right - t.bounds.left) * (t.bounds.bottom - t.bounds.top);
      if (area > 0 && overlapArea(t.bounds, zone.box) / area > 0.05) covered.push({ layer: t.name, by: zone.label });
    }
  }
  return { mainLetterPx, letter: mainLetterPx === null ? null : letterLevel(mainLetterPx), covered };
}

/** The smallest placement where the main text still reads at a glance, or null when none does. */
export function smallestReadableWidth(texts: TextBox[]): number | null {
  const main = Math.max(0, ...texts.map((t) => t.capHeight));
  if (main <= 0) return null;
  const widths = [...new Set(PLACEMENTS.map((p) => p.width))].sort((a, b) => a - b);
  return widths.find((w) => letterLevel((main * w) / CANVAS_WIDTH) === 'good') ?? null;
}

const WORD = /[\p{L}\p{N}]+/gu;

function words(text: string): string[] {
  return (text.toLocaleLowerCase('vi').match(WORD) ?? []).filter((w) => w.length > 1);
}

/**
 * How much of the thumbnail's text repeats the video title. The title is shown beside the
 * picture everywhere, so repeated words spend the picture on something the viewer reads anyway.
 */
export function titleRepeat(thumbnailText: string, title: string): { share: number; repeated: string[] } {
  const own = words(thumbnailText);
  if (own.length === 0) return { share: 0, repeated: [] };
  const inTitle = new Set(words(title));
  const repeated = own.filter((w) => inTitle.has(w));
  return { share: repeated.length / own.length, repeated: [...new Set(repeated)] };
}
