import type { Benchmark, DesignDocument } from '@thumbdesk/shared';
import { fileUrl } from '@/lib/api';
import { formatMetric } from '@/lib/format';
import { DocumentView } from '@/canvas/document-view';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { Button } from '@/components/ui/button';

export function BenchmarkTable({
  yours,
  yoursLabel,
  yourScore,
  benchmarks,
  isPartial,
  onRefresh,
  canRefresh,
}: {
  yours: DesignDocument | null;
  yoursLabel: string;
  yourScore: number | null;
  benchmarks: Benchmark[];
  isPartial: boolean;
  onRefresh: () => void;
  canRefresh: boolean;
}) {
  const scored = benchmarks.filter((b) => b.scoreTotal !== null).sort((a, b) => (b.scoreTotal ?? 0) - (a.scoreTotal ?? 0));
  const rank = yourScore === null ? null : 1 + scored.filter((b) => (b.scoreTotal ?? 0) > yourScore).length;
  return (
    <Card>
      <h2 className="text-lg font-semibold">Compare with benchmarks</h2>
      <p className="mb-2 text-xs text-text-2">
        Mọi thumbnail được chấm bằng cùng một bộ tiêu chí. Số view của đối thủ lấy từ TubeIQ; CTR trên kênh lấy từ YouTube.
        {isPartial && ' Lần này không lấy được dữ liệu đối thủ.'}
      </p>
      {scored.length === 0 ? (
        <EmptyState
          text="Chưa có thumbnail đối chiếu đã chấm."
          action={
            <Button size="sm" onClick={onRefresh} disabled={!canRefresh}>
              Get benchmarks
            </Button>
          }
        />
      ) : (
        <>
          {rank !== null && (
            <p className="mb-2 text-sm">
              Yours ranks <span className="num">{rank}</span> of <span className="num">{scored.length + 1}</span> on the same criteria.
            </p>
          )}
          <table className="w-full text-left text-xs">
            <thead className="text-text-3">
              <tr>
                <th className="pb-1 font-normal">Thumbnail</th>
                <th className="pb-1 text-right font-normal">Score</th>
                <th className="pb-1 text-right font-normal">Real result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              <tr className="bg-accent-soft">
                <td className="py-1.5 pl-1">
                  <div className="flex items-center gap-2">
                    <DocumentView document={yours} width={56} />
                    <div>
                      <p className="text-text">{yoursLabel}</p>
                      <p className="text-[11px] text-text-2">Not published yet</p>
                    </div>
                  </div>
                </td>
                <td className="num py-1.5 text-right text-xs">{yourScore ?? '—'}</td>
                <td className="py-1.5 pr-1 text-right text-text-3">—</td>
              </tr>
              {scored.map((b) => (
                <tr key={b.id}>
                  <td className="py-1.5 pl-1">
                    <div className="flex items-center gap-2">
                      <img src={fileUrl(b.thumbnailFileId)} alt="" className="aspect-video w-14 rounded object-cover" loading="lazy" />
                      <div className="min-w-0">
                        <p className="truncate text-text">{b.label}</p>
                        <p className="text-[11px] text-text-2">{b.source === 'tubeiq' ? 'Competitor · TubeIQ' : 'On your channel'}</p>
                      </div>
                    </div>
                  </td>
                  <td className="num py-1.5 text-right text-xs">{b.scoreTotal}</td>
                  <td className="py-1.5 pr-1 text-right font-mono text-[11px] text-text-2">{formatMetric(b)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Card>
  );
}
