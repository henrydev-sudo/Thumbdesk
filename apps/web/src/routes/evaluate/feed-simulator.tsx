import { MAX_FEED_VIDEOS, type DesignDocument, type FeedVideo } from '@thumbdesk/shared';
import { Loader2, Plus, Shuffle, X } from 'lucide-react';
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { errorMessage, fileUrl } from '@/lib/api';
import { cn } from '@/lib/cn';
import { DocumentView } from '@/canvas/document-view';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Banner, EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { Input, Segmented } from '@/components/ui/field';
import { compactViews, timeAgo, typicalMeta } from './feed-format';
import { ToggleButton } from './toggle-button';
import { useYoutubePicture } from './use-youtube-picture';
import { useAddFeedVideos, useClearFeed, useFeedVideos, useRemoveFeedVideo } from './useFeedVideos';
import type { FeedReference } from './youtube-placements';

type View = 'home' | 'search' | 'next' | 'phone';
type Theme = 'dark' | 'light';

const THEME: Record<Theme, { page: string; text: string; sub: string; chip: string }> = {
  dark: { page: '#0f0f0f', text: '#f1f1f1', sub: '#aaaaaa', chip: '#272727' },
  light: { page: '#ffffff', text: '#0f0f0f', sub: '#606060', chip: '#f2f2f2' },
};

/** Thumbnail width and how many videos each view shows, as on YouTube at a common size. */
const VIEWS: Record<View, { label: string; width: number; count: number; note: string }> = {
  home: { label: 'Home', width: 300, count: 12, note: 'Lưới trang chủ trên máy tính.' },
  search: { label: 'Search', width: 360, count: 6, note: 'Kết quả tìm kiếm, tiêu đề bên phải ảnh.' },
  next: { label: 'Up next', width: 168, count: 10, note: 'Cột gợi ý cạnh video đang xem, ảnh nhỏ nhất.' },
  phone: { label: 'Phone', width: 344, count: 6, note: 'Feed trên điện thoại, mỗi video một hàng.' },
};

type Item = { key: string; kind: 'yours' | 'video' | 'reference'; fileId?: string; title: string; channel: string; meta: string; duration: string; feedVideoId?: string };

/** A small seeded random generator, so a shuffle stays put until the next press. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text: string): number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** A believable duration for a video whose real length we do not know. */
function durationOf(key: string): string {
  const h = hash(key);
  return `${4 + (h % 26)}:${String((h >>> 5) % 60).padStart(2, '0')}`;
}

function metaOf(v: FeedVideo): string {
  return [v.viewCount !== null ? compactViews(v.viewCount) : null, v.publishedAt ? timeAgo(v.publishedAt) : null].filter(Boolean).join(' · ');
}

function Picture({ item, doc, picture, width, isMarked, onRemove }: { item: Item; doc: DesignDocument | null; picture: string | null; width: number; isMarked: boolean; onRemove?: () => void }) {
  const height = Math.round((width * 9) / 16);
  return (
    <div className={cn('group relative shrink-0 overflow-hidden', width >= 300 ? 'rounded-xl' : 'rounded-lg', isMarked && item.kind === 'yours' && 'ring-[3px] ring-accent')} style={{ width, height }}>
      {item.kind === 'yours' && picture ? (
        // Shown like the others: a YouTube-quality JPG in an <img>, scaled by the browser.
        <img src={picture} alt="" className="h-full w-full bg-[#272727] object-cover" />
      ) : item.kind === 'yours' ? (
        <DocumentView document={doc} width={width} className="rounded-none" ariaLabel="Your thumbnail in the feed" />
      ) : (
        <img src={fileUrl(item.fileId ?? '')} alt="" className="h-full w-full bg-[#272727] object-cover" loading="lazy" />
      )}
      <span className="num absolute bottom-1 right-1 rounded bg-black/80 px-1 text-[11px] font-medium text-white">{item.duration}</span>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={`Remove ${item.title} from the feed`} className="absolute left-1 top-1 hidden h-6 w-6 items-center justify-center rounded bg-black/80 text-white group-hover:flex focus:flex">
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      )}
    </div>
  );
}

function Lines({ item, theme, isSmall, isMarked }: { item: Item; theme: Theme; isSmall?: boolean; isMarked: boolean }) {
  const t = THEME[theme];
  return (
    <div className="min-w-0">
      <p className={cn('line-clamp-2 font-medium leading-snug', isSmall ? 'text-[13px]' : 'text-sm')} style={{ color: t.text }} title={item.title}>
        {item.title}
      </p>
      <p className="mt-0.5 truncate text-xs" style={{ color: t.sub }}>
        {item.channel}
      </p>
      {item.meta && (
        <p className="truncate text-xs" style={{ color: t.sub }}>
          {item.meta}
        </p>
      )}
      {isMarked && item.kind === 'yours' && <p className="mt-0.5 text-[11px] font-medium text-accent">Yours</p>}
    </div>
  );
}

function FeedItem({ item, view, theme, doc, pictureUrl, isMarked, onRemove }: { item: Item; view: View; theme: Theme; doc: DesignDocument | null; pictureUrl: string | null; isMarked: boolean; onRemove?: () => void }) {
  const width = VIEWS[view].width;
  const picture = <Picture item={item} doc={doc} picture={pictureUrl} width={width} isMarked={isMarked} onRemove={onRemove} />;
  if (view === 'search' || view === 'next') {
    return (
      <div className="flex gap-3">
        {picture}
        <Lines item={item} theme={theme} isSmall={view === 'next'} isMarked={isMarked} />
      </div>
    );
  }
  return (
    <div style={{ width }}>
      {picture}
      <div className="mt-2.5 flex gap-2.5">
        <span className="h-9 w-9 shrink-0 rounded-full" style={{ background: THEME[theme].chip }} aria-hidden />
        <Lines item={item} theme={theme} isMarked={isMarked} />
      </div>
    </div>
  );
}

/**
 * A YouTube page with the option's thumbnail placed among real videos: from links the user
 * pastes (a video, or a channel's latest uploads) and the topic's references.
 */
export function FeedSimulator({ projectId, document: doc, title, channel, references }: { projectId: string; document: DesignDocument | null; title: string; channel: string; references: FeedReference[] }) {
  const videos = useFeedVideos(projectId);
  const add = useAddFeedVideos(projectId);
  const remove = useRemoveFeedVideo(projectId);
  const clear = useClearFeed(projectId);
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState('');
  const [view, setView] = useState<View>('home');
  const [theme, setTheme] = useState<Theme>('dark');
  const [hasReferences, setHasReferences] = useState(true);
  const [isMarked, setIsMarked] = useState(false);
  // A random place from the start: a fixed first place would give yours away.
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e9) + 2);
  const youtubePicture = useYoutubePicture(doc);

  const list = videos.data ?? [];
  const items = useMemo(() => {
    const others: Item[] = [
      ...list.map((v): Item => ({ key: v.id, kind: 'video', fileId: v.thumbnailFileId, title: v.title ?? 'Untitled video', channel: v.channelTitle ?? 'YouTube', meta: metaOf(v), duration: durationOf(v.youtubeVideoId), feedVideoId: v.id })),
      ...(hasReferences ? references.map((r): Item => ({ key: r.id, kind: 'reference', fileId: r.fileId, title: r.label, channel: r.source, meta: '', duration: durationOf(r.id) })) : []),
    ];
    const rand = random(seed);
    for (let i = others.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      [others[i], others[j]] = [others[j] as Item, others[i] as Item];
    }
    const shown = others.slice(0, VIEWS[view].count - 1);
    // Yours lands somewhere in the first screen, not always in the same place.
    const at = Math.floor(rand() * Math.min(shown.length + 1, view === 'home' ? 6 : 3));
    // The same kind of line as the videos around it: their middle views and age, a believable length.
    const yours: Item = { key: 'yours', kind: 'yours', title: title || 'Untitled video', channel, meta: typicalMeta(list), duration: durationOf(`yours-${projectId}`) };
    return { shown: [...shown.slice(0, at), yours, ...shown.slice(at)], total: others.length };
  }, [list, references, hasReferences, seed, view, title, channel, projectId]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    add.mutate(url.trim(), { onSuccess: () => setUrl('') });
  };
  const result = add.data;
  const t = THEME[theme];
  const isEmpty = items.total === 0;

  return (
    <Card>
      <h2 className="text-lg font-semibold">Feed test</h2>
      <p className="text-xs text-text-2">Thumbnail của bạn được xếp lẫn vào video thật. Bạn nhìn lướt như người xem: mắt có dừng ở ảnh của bạn trước không.</p>

      <form onSubmit={submit} className="mt-3 flex gap-2">
        <Input ref={input} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a YouTube video or channel link" aria-label="YouTube video or channel link" className="flex-1" disabled={add.isPending} />
        <Button type="submit" variant="outline" disabled={!url.trim() || add.isPending || list.length >= MAX_FEED_VIDEOS}>
          {add.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
          {add.isPending ? 'Adding…' : 'Add to feed'}
        </Button>
      </form>
      <p className="mt-1 text-[11px] text-text-3">Link video (youtube.com/watch?v=…, youtu.be/…) thêm một video. Link kênh (youtube.com/@ten-kenh) thêm 12 video mới nhất, không lấy Shorts.</p>
      {add.error && (
        <Banner tone="danger" className="mt-2">
          {errorMessage(add.error)}
        </Banner>
      )}
      {result && !add.isPending && (
        <Banner tone={result.failed > 0 ? 'warning' : 'success'} className="mt-2">
          {result.added.length > 0 ? `Đã thêm ${result.added.length} video${result.channelTitle ? ` của kênh ${result.channelTitle}` : ''}.` : 'Không có video mới.'}
          {result.alreadyIn > 0 && ` ${result.alreadyIn} video đã có trong feed.`}
          {result.failed > 0 && ` ${result.failed} video không lấy được ảnh.`}
        </Banner>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Segmented ariaLabel="YouTube page" value={view} onChange={setView} options={(Object.keys(VIEWS) as View[]).map((v) => ({ value: v, label: VIEWS[v].label }))} />
        <Segmented
          ariaLabel="YouTube theme"
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'dark', label: 'Dark' },
            { value: 'light', label: 'Light' },
          ]}
        />
        <ToggleButton isOn={hasReferences} onChange={setHasReferences}>
          Topic references
        </ToggleButton>
        <ToggleButton isOn={isMarked} onChange={setIsMarked}>
          Mark mine
        </ToggleButton>
        <Button variant="ghost" size="sm" onClick={() => setSeed(Math.floor(Math.random() * 1e9) + 2)} disabled={isEmpty}>
          <Shuffle className="h-3.5 w-3.5" aria-hidden />
          Shuffle
        </Button>
        <span className="ml-auto text-xs text-text-3">
          {list.length} video{list.length === 1 ? '' : 's'} from links{hasReferences && references.length > 0 ? ` · ${references.length} references` : ''}
        </span>
        {list.length > 0 && (
          <Button variant="ghost" size="sm" onClick={() => clear.mutate()} disabled={clear.isPending}>
            Remove all
          </Button>
        )}
      </div>
      <p className="mt-1 text-[11px] text-text-3">
        {VIEWS[view].note} Ảnh của bạn đi qua nén JPG như YouTube; dòng lượt xem và thời gian của bạn lấy mức giữa của các video bên cạnh. Thời lượng video là số giả lập.
      </p>
      {!title && (
        <Banner tone="warning" className="mt-2">
          Chưa có Video title nên ảnh của bạn hiện là "Untitled video" và dễ bị nhận ra. Bạn nhập Video title ở bước Resources.
        </Banner>
      )}
      {youtubePicture.error && (
        <Banner tone="warning" className="mt-2">
          Không dựng được ảnh chất lượng YouTube ({youtubePicture.error}). Feed đang hiện ảnh nét gốc.
        </Banner>
      )}

      <div className="mt-3">
        {videos.isLoading ? (
          <div className="grid grid-cols-3 gap-4">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="aspect-video w-full" />
            ))}
          </div>
        ) : videos.error ? (
          <ErrorState message={`Không tải được danh sách video: ${errorMessage(videos.error)}`} onRetry={() => void videos.refetch()} />
        ) : isEmpty ? (
          <EmptyState
            text="Chưa có video nào để xếp cạnh thumbnail của bạn. Bạn dán link video hoặc link kênh đối thủ ở trên."
            action={
              <Button size="sm" variant="outline" onClick={() => input.current?.focus()}>
                Paste a link
              </Button>
            }
          />
        ) : (
          <div className={cn('overflow-x-auto rounded p-4', view === 'phone' && 'flex justify-center')} style={{ background: view === 'phone' ? '#222222' : t.page }}>
            <div
              className={cn(view === 'home' ? 'grid gap-x-4 gap-y-6' : 'flex flex-col', view === 'search' && 'gap-4', view === 'next' && 'w-[420px] gap-2', view === 'phone' && 'w-[376px] gap-5 rounded-[28px] p-4')}
              style={view === 'home' ? { gridTemplateColumns: `repeat(auto-fill, ${VIEWS.home.width}px)` } : view === 'phone' ? { background: t.page } : undefined}
            >
              {items.shown.map((item) => (
                <FeedItem key={item.key} item={item} view={view} theme={theme} doc={doc} pictureUrl={youtubePicture.url} isMarked={isMarked} onRemove={item.feedVideoId ? () => remove.mutate(item.feedVideoId as string) : undefined} />
              ))}
            </div>
          </div>
        )}
      </div>
      {remove.error && (
        <Banner tone="danger" className="mt-2">
          {errorMessage(remove.error)}
        </Banner>
      )}
    </Card>
  );
}
