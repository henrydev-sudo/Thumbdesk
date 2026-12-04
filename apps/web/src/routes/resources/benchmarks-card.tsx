import type { Benchmark, ProjectBundle } from '@thumbdesk/shared';
import { RefreshCw } from 'lucide-react';
import { fileUrl } from '@/lib/api';
import { formatMetric } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Banner, EmptyState } from '@/components/ui/feedback';
import { Dot } from '@/components/ui/status';

function BenchmarkTile({ b }: { b: Benchmark }) {
  return (
    <li className="min-w-0">
      <div className="relative aspect-video overflow-hidden rounded bg-surface-2">
        <img src={fileUrl(b.thumbnailFileId)} alt={b.label} className="h-full w-full object-cover" loading="lazy" />
        {b.scoreTotal !== null && <span className="num absolute right-1 top-1 rounded bg-black/75 px-1 text-[11px]">{b.scoreTotal}</span>}
      </div>
      <p className="mt-1 truncate text-xs">{b.label}</p>
      <p className="flex items-center gap-1.5 whitespace-nowrap text-[11px] text-text-2">
        <Dot tone={b.source === 'tubeiq' ? 'muted' : 'info'} />
        <span className="min-w-0 flex-1 truncate">{b.source === 'tubeiq' ? 'TubeIQ' : 'Your channel'}</span>
        <span className="font-mono">{formatMetric(b).replace(' views', '')}</span>
      </p>
    </li>
  );
}

export function BenchmarksCard({ bundle, onResearch, isResearching, canRun }: { bundle: ProjectBundle; onResearch: () => void; isResearching: boolean; canRun: boolean }) {
  const list = bundle.benchmarks;
  const tubeiqCount = list.filter((b) => b.source === 'tubeiq').length;
  return (
    <Card>
      <CardHeader
        step={3}
        title="Benchmark thumbnails"
        hint="Thumbnail để đối chiếu chất lượng: của đối thủ lấy từ TubeIQ, và thumbnail đang chạy trên kênh của bạn."
        action={
          list.length > 0 && (
            <Button size="sm" variant="outline" onClick={onResearch} disabled={!canRun || isResearching}>
              <RefreshCw className={isResearching ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} aria-hidden />
              {tubeiqCount > 0 ? `${tubeiqCount} from TubeIQ · get more` : 'Get more from TubeIQ'}
            </Button>
          )
        }
      />
      {bundle.benchmarksPartial && (
        <Banner
          tone="warning"
          className="mb-3"
          action={
            <Button size="sm" variant="outline" onClick={onResearch} disabled={!canRun || isResearching}>
              Retry
            </Button>
          }
        >
          Không lấy được thumbnail đối thủ. Bạn vẫn đi tiếp được bằng thumbnail của kênh.
        </Banner>
      )}
      {list.length === 0 ? (
        isResearching ? (
          <ul className="grid grid-cols-4 gap-2" aria-busy="true">
            {Array.from({ length: 4 }, (_, i) => (
              <li key={i} className="aspect-video animate-pulse rounded bg-surface-2" />
            ))}
          </ul>
        ) : (
          <EmptyState
            text="Chưa có thumbnail đối chiếu. Research agent lấy từ TubeIQ và từ kênh của bạn."
            action={
              <Button size="sm" variant="outline" onClick={onResearch} disabled={!canRun}>
                Get from TubeIQ
              </Button>
            }
          />
        )
      ) : (
        <ul className="grid grid-cols-4 gap-2">
          {list.map((b) => (
            <BenchmarkTile key={b.id} b={b} />
          ))}
        </ul>
      )}
    </Card>
  );
}
