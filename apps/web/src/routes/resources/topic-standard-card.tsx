import type { Benchmark, ProjectBundle, Standard, StandardReference } from '@thumbdesk/shared';
import { RefreshCw, Settings2, Sparkles } from 'lucide-react';
import { errorMessage, fileUrl } from '@/lib/api';
import { cn } from '@/lib/cn';
import { benchmarkSource, formatCount, realResult } from '@/lib/format';
import { Link, standardsPath } from '@/lib/router';
import { useStandardList } from '@/data/use-standards';
import { TemplateGuideLines, TemplatePreview } from '@/components/template-preview';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Banner, EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { Label } from '@/components/ui/field';
import { Dot } from '@/components/ui/status';
import { useUpdateProject } from './useResources';

const LINK_BUTTON = 'rounded border border-border-strong px-2.5 py-1 text-xs hover:bg-surface-2';

function ReferenceTile({ r, score }: { r: StandardReference; score: Benchmark | undefined }) {
  const facts = [r.channelTitle, r.viewCount !== null ? `${formatCount(r.viewCount)} views` : null, r.ctrBp !== null ? `CTR ${(r.ctrBp / 100).toFixed(1)}%` : null].filter(Boolean);
  return (
    <li className="min-w-0">
      <div className="relative aspect-video overflow-hidden rounded bg-surface-2">
        <img src={fileUrl(r.fileId)} alt={r.label} className="h-full w-full object-cover" loading="lazy" />
        {score?.scoreTotal != null && (
          <span className="num absolute right-1 top-1 rounded bg-black/75 px-1 text-[11px]" title={score.isSimulated ? 'Simulated score' : 'Score on this topic'}>
            {score.scoreTotal}
          </span>
        )}
      </div>
      <p className="mt-1 truncate text-xs" title={r.label}>
        {r.label}
      </p>
      <p className="truncate text-[11px] text-text-2" title={facts.join(' · ')}>
        {facts.length > 0 ? facts.join(' · ') : 'No real result entered'}
      </p>
    </li>
  );
}

/** Rows from before topic standards (TubeIQ research), shown until a topic is chosen. */
function EarlierBenchmarks({ list }: { list: Benchmark[] }) {
  return (
    <div className="mt-3">
      <p className="mb-2 text-xs text-text-3">Thumbnail đối chiếu cũ, có từ trước khi có bộ tiêu chuẩn. Chọn chủ đề sẽ thay chúng.</p>
      <ul className="grid grid-cols-4 gap-2">
        {list.map((b) => {
          const result = realResult(b);
          return (
            <li key={b.id} className="min-w-0">
              <div className="relative aspect-video overflow-hidden rounded bg-surface-2">
                <img src={fileUrl(b.thumbnailFileId)} alt={b.label} className="h-full w-full object-cover opacity-70" loading="lazy" />
                {b.scoreTotal !== null && <span className="num absolute right-1 top-1 rounded bg-black/75 px-1 text-[11px]">{b.scoreTotal}</span>}
              </div>
              <p className="mt-1 truncate text-xs" title={b.label}>
                {b.label}
              </p>
              <p className="truncate text-[11px] text-text-2">{[benchmarkSource(b), result?.main].filter(Boolean).join(' · ')}</p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The template new options are built on: one of the topic's, or the idea agent's pick per option. */
function TemplatePicker({ bundle, standard, disabled }: { bundle: ProjectBundle; standard: Standard; disabled: boolean }) {
  const update = useUpdateProject(bundle.project.id);
  const chosen = standard.templates.find((t) => t.id === bundle.project.templateId) ?? null;
  const identity = bundle.channel.identity;
  const look = identity ? { fontFamily: identity.fontFamily, fill: identity.textFill, strokeColor: identity.textStroke } : null;
  const tile = (isOn: boolean) => cn('w-32 shrink-0 rounded border p-1.5 text-left disabled:opacity-60', isOn ? 'border-accent bg-accent-soft' : 'border-border hover:border-border-strong');
  if (standard.templates.length === 0) {
    return (
      <p className="mb-3 text-xs text-text-2">
        Chủ đề này chưa có mẫu thiết kế, nên AI dùng bố cục mặc định. Bạn thêm mẫu ở{' '}
        <Link href={standardsPath(standard.id, bundle.project.id)} className="text-accent hover:underline">
          Manage standards
        </Link>
        .
      </p>
    );
  }
  return (
    <div className="mb-3">
      <p className="mb-1 text-xs font-medium text-text-2">
        Design template <span className="font-normal text-text-3">· dùng cho các phương án tạo sau khi chọn</span>
      </p>
      <div className="scrollbar-thin flex gap-2 overflow-x-auto pb-1" role="radiogroup" aria-label="Design template">
        <button type="button" role="radio" aria-checked={!chosen} disabled={disabled || update.isPending} className={tile(!chosen)} onClick={() => chosen && update.mutate({ templateId: null })}>
          <span className="flex aspect-video items-center justify-center rounded bg-surface-2 text-text-2">
            <Sparkles className="h-5 w-5" aria-hidden />
          </span>
          <span className="mt-1 block truncate text-xs">AI picks</span>
        </button>
        {standard.templates.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={chosen?.id === t.id} disabled={disabled || update.isPending} className={tile(chosen?.id === t.id)} title={t.note || t.name} onClick={() => chosen?.id !== t.id && update.mutate({ templateId: t.id })}>
            <TemplatePreview layout={t.layout} fallbackLook={look} />
            <span className="mt-1 block truncate text-xs">{t.name}</span>
          </button>
        ))}
      </div>
      {chosen && (chosen.note || chosen.guide) && (
        <div className="mt-1.5 rounded border border-border bg-bg/40 p-2">
          {chosen.note && (
            <p className="text-xs text-text-2">
              <span className="text-text-3">Use when · </span>
              {chosen.note}
            </p>
          )}
          <TemplateGuideLines template={chosen} className={chosen.note ? 'mt-1.5' : undefined} />
        </div>
      )}
      {update.isError && <p className="mt-1 text-xs text-danger">{errorMessage(update.error)}</p>}
    </div>
  );
}

/**
 * Card 3: the topic standard the project is scored on. It sets the criteria's points and
 * guidance, and brings the reference pictures the Research agent scores for comparison.
 */
export function TopicStandardCard({ bundle, onResearch, isResearching, canRun }: { bundle: ProjectBundle; onResearch: () => void; isResearching: boolean; canRun: boolean }) {
  const projectId = bundle.project.id;
  const standards = useStandardList();
  const update = useUpdateProject(projectId);
  const standard = bundle.standard;
  const references = standard?.references ?? [];
  const scoreOf = new Map(bundle.benchmarks.filter((b) => standard && b.source === 'standard' && b.standardVersionId === standard.versionId).map((b) => [b.standardReferenceId, b]));
  const unscored = references.filter((r) => !scoreOf.has(r.id)).length;
  const isSimulated = [...scoreOf.values()].some((b) => b.isSimulated);
  const earlier = standard ? [] : bundle.benchmarks.filter((b) => b.source !== 'standard' && b.source !== 'idea');
  const options = standards.data ?? [];
  const isChosenListed = !standard || options.some((s) => s.id === standard.id);

  const choose = (value: string) => {
    const standardId = value || null;
    if (standardId === bundle.project.standardId) return;
    if (bundle.options.length > 0 && !window.confirm('Đổi chủ đề làm điểm đã chấm hết hiệu lực; dự án đã duyệt sẽ phải chấm và duyệt lại. Bạn đổi chủ đề?')) return;
    update.mutate({ standardId });
  };

  return (
    <Card>
      <CardHeader
        step={3}
        title="Topic standard"
        hint="Chủ đề quyết định danh sách tiêu chí chấm, điểm tối đa và hướng dẫn chấm của từng tiêu chí, cùng ảnh tham chiếu để so sánh. Đổi chủ đề thì bạn chấm lại."
        action={
          <Link href={standardsPath(standard?.id, projectId)} className="flex h-7 items-center gap-1.5 rounded px-2.5 text-xs text-text-2 hover:bg-surface-2 hover:text-text">
            <Settings2 className="h-3.5 w-3.5" aria-hidden />
            Manage standards
          </Link>
        }
      />
      <div className="mb-3 flex items-end gap-3">
        <div className="min-w-0 flex-1">
          <Label htmlFor="topic-standard">Topic</Label>
          {standards.isLoading ? (
            <Skeleton className="h-8" />
          ) : standards.isError ? (
            <ErrorState message={errorMessage(standards.error)} onRetry={() => void standards.refetch()} />
          ) : (
            <select
              id="topic-standard"
              className="h-8 w-full rounded border border-border-strong bg-surface-2 px-2 text-sm"
              value={bundle.project.standardId ?? ''}
              disabled={!canRun || update.isPending}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">No topic · built-in rubric v1</option>
              {!isChosenListed && standard && <option value={standard.id}>{standard.name} (removed)</option>}
              {options.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · v{s.version} · {s.referenceCount} pictures
                </option>
              ))}
            </select>
          )}
        </div>
        {references.length > 0 && (
          <Button size="sm" variant="outline" className="h-8" onClick={onResearch} disabled={!canRun || isResearching}>
            <RefreshCw className={isResearching ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} aria-hidden />
            {scoreOf.size > 0 ? 'Score again' : 'Score references'}
          </Button>
        )}
      </div>
      {update.isError && (
        <Banner tone="danger" className="mb-3">
          {errorMessage(update.error)}
        </Banner>
      )}
      {standard && <TemplatePicker bundle={bundle} standard={standard} disabled={!canRun} />}
      {standard && references.length > 0 && unscored > 0 && !isResearching && (
        <p className="mb-2 flex items-center gap-1.5 text-xs text-text-2">
          <Dot tone="warning" />
          {unscored === references.length ? `Ảnh tham chiếu chưa được chấm theo version ${standard.version}.` : `${unscored} ảnh chưa được chấm theo version ${standard.version}.`} Bạn bấm{' '}
          {scoreOf.size > 0 ? 'Score again' : 'Score references'}.
        </p>
      )}
      {isSimulated && (
        <p className="mb-2 flex items-center gap-1.5 text-xs text-text-2">
          <Dot tone="warning" />
          Điểm này là giả lập, chưa phải AI chấm thật. Bạn bấm Score again khi AI sẵn sàng; nếu điểm vẫn là giả lập, bạn báo người quản trị ThumbDesk.
        </p>
      )}
      {!standard ? (
        <>
          {options.length === 0 && !standards.isLoading ? (
            <EmptyState
              text="Chưa có chủ đề nào. Bạn tạo chủ đề ở trang Standards."
              action={
                <Link href={standardsPath(null, projectId)} className={LINK_BUTTON}>
                  Open standards
                </Link>
              }
            />
          ) : (
            <EmptyState text="Chưa chọn chủ đề. Điểm dùng bộ tiêu chí mặc định và không có ảnh tham chiếu." />
          )}
          {earlier.length > 0 && <EarlierBenchmarks list={earlier} />}
        </>
      ) : references.length === 0 ? (
        <EmptyState
          text={`Chủ đề ${standard.name} chưa có ảnh tham chiếu.`}
          action={
            <Link href={standardsPath(standard.id, projectId)} className={LINK_BUTTON}>
              Add pictures
            </Link>
          }
        />
      ) : (
        <ul className="grid grid-cols-4 gap-2" aria-busy={isResearching}>
          {references.map((r) => (
            <ReferenceTile key={r.id} r={r} score={scoreOf.get(r.id)} />
          ))}
        </ul>
      )}
    </Card>
  );
}
