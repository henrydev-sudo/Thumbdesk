import { APPROVAL_THRESHOLD, OWNER_NAME, TEAMS, type ExportFileId, type ProjectBundle, type PsdOptions } from '@thumbdesk/shared';
import { ArrowLeft, Download, Loader2, PackageCheck, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import { errorMessage } from '@/lib/api';
import { formatBytes, formatDateTime } from '@/lib/format';
import { navigate, screenPath } from '@/lib/router';
import { DocumentView } from '@/canvas/document-view';
import { latestRun, useAgentState } from '@/data/use-agent-state';
import { useEvaluations } from '@/data/use-evaluations';
import { useProjectEvents } from '@/data/use-project-actions';
import { AgentCard, agentStatus } from '@/components/agent-card';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Banner, Skeleton } from '@/components/ui/feedback';
import { StatusDot } from '@/components/ui/status';
import { cn } from '@/lib/cn';
import { ExportHistory } from './export-history';
import { FileList, type FileRow } from './file-list';
import { InsidePsd } from './inside-psd';
import { useChannelUpload, useCreateExport, useHumanWork, useLatestExport, usePreparedFiles, usePsdPlan } from './useExport';

const ALL_FILES: ExportFileId[] = ['jpg', 'png', 'psd', 'originals', 'history', 'ownership', 'reference'];
const DEFAULT_PSD: PsdOptions = { embedOriginals: true, keepTextEditable: true, keepMasks: true };

/** Manifest paths that make up each file choice, to show real sizes after export. */
function manifestBytes(id: ExportFileId, files: Array<{ path: string; bytes: number }>): number | null {
  const match = (p: string) =>
    id === 'jpg' ? p === 'thumbnail.jpg' : id === 'png' ? p === 'thumbnail.png' : id === 'psd' ? p === 'design.psd' : id === 'originals' ? p.startsWith('originals/') : id === 'history' ? p.startsWith('edit-history.') : id === 'ownership' ? p === 'ownership-statement.pdf' : p === 'reference-note.pdf';
  const hits = files.filter((f) => match(f.path));
  return hits.length === 0 ? null : hits.reduce((s, f) => s + f.bytes, 0);
}

function sameSelection(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && [...a].sort().join() === [...b].sort().join();
}

function samePsdOptions(a: PsdOptions, b: PsdOptions): boolean {
  return a.embedOriginals === b.embedOriginals && a.keepTextEditable === b.keepTextEditable && a.keepMasks === b.keepMasks;
}

export function ExportPage({ bundle }: { bundle: ProjectBundle }) {
  const projectId = bundle.project.id;
  const project = bundle.project;
  const option = bundle.options.find((o) => o.id === project.approvedOptionId);
  const isApproved = Boolean(project.approvedAt && option && option.documentVersion === project.approvedDocumentVersion);
  const [selected, setSelected] = useState<Set<ExportFileId>>(() => new Set(ALL_FILES));
  const [psdOptions, setPsdOptions] = useState<PsdOptions>(DEFAULT_PSD);
  const [step, setStep] = useState<string | null>(null);

  const agentState = useAgentState(projectId);
  const latest = useLatestExport(projectId);
  const humanWork = useHumanWork(projectId);
  const events = useProjectEvents(projectId);
  const evaluations = useEvaluations(projectId);
  const plan = usePsdPlan(bundle, option, psdOptions);
  const prepared = usePreparedFiles(bundle, isApproved ? option : undefined, plan, selected.has('psd'));
  const create = useCreateExport(projectId);
  const upload = useChannelUpload(projectId);

  const exp = latest.data?.export ?? null;
  const channelUpload = latest.data?.upload ?? null;
  const isExportCurrent = Boolean(exp && project.approvedAt && exp.createdAt >= project.approvedAt && exp.optionId === project.approvedOptionId);
  const isSameChoice = Boolean(exp && sameSelection(exp.selectedFiles, [...selected]) && samePsdOptions(exp.psdOptions, psdOptions));
  const isExported = exp?.status === 'active' && isExportCurrent && isSameChoice;
  const isExporting = create.isPending || exp?.status === 'pending';
  const isBusy = isExporting || agentState.isWorking;
  const score = evaluations.data?.find((e) => e.optionId === option?.id)?.evaluation;

  const rows: FileRow[] = useMemo(() => {
    const m = isExported && exp?.manifest ? exp.manifest.files : null;
    const f = prepared.files;
    const originalsBytes = bundle.sourceImages.reduce((s, i) => s + i.byteSize, 0);
    const n = bundle.sourceImages.length;
    const steps = events.data?.length ?? 0;
    const refs = bundle.ideaReferences.length;
    const pick = (id: ExportFileId, browser: number | null, isEstimate: boolean, note?: string) => {
      const fromManifest = m ? manifestBytes(id, m) : null;
      return fromManifest !== null ? { bytes: fromManifest, isEstimate: false } : { bytes: browser, isEstimate, note };
    };
    return [
      { id: 'jpg', label: 'JPG for YouTube', description: '1280 × 720, dưới giới hạn 2 MB của YouTube', ...pick('jpg', f?.jpgEstimate.size ?? null, true, prepared.isPreparing ? 'Preparing' : undefined) },
      { id: 'png', label: 'PNG, full quality', description: 'Bản lưu trữ không nén', ...pick('png', f?.png.size ?? null, false, prepared.isPreparing ? 'Preparing' : undefined) },
      { id: 'psd', label: 'Layered design file (PSD)', description: 'Mở bằng Photoshop. Giữ từng layer, tên layer, mask và chữ còn sửa được', ...pick('psd', f?.psd?.size ?? null, false, prepared.isPreparing ? 'Preparing' : undefined) },
      { id: 'originals', label: 'Original source photos', description: `${n} ảnh gốc chưa chỉnh sửa, kèm thời điểm tải lên`, ...pick('originals', originalsBytes, false) },
      { id: 'history', label: 'Edit history (PDF)', description: `${steps} bước: ai làm (bạn hay AI), làm gì, lúc nào. Kèm bản JSON có chuỗi hash`, ...pick('history', null, false, 'At export') },
      { id: 'ownership', label: 'Ownership statement (PDF)', description: `Chủ sở hữu ${OWNER_NAME}, người thiết kế, ngày tạo`, ...pick('ownership', null, false, 'At export') },
      { id: 'reference', label: 'Reference note (PDF)', description: `Ghi rõ đã học ý tưởng gì từ ${refs} thumbnail mẫu, không sao chép hình ảnh`, ...pick('reference', null, false, 'At export') },
    ];
  }, [prepared, isExported, exp, bundle.sourceImages, bundle.ideaReferences.length, events.data]);

  const chosen = rows.filter((r) => selected.has(r.id));
  const totalBytes = chosen.reduce((s, r) => s + (r.bytes ?? 0), 0);
  const isApprox = chosen.some((r) => r.isEstimate || r.bytes === null);
  const sizeLabel = `${isApprox ? '≈ ' : ''}${formatBytes(totalBytes)}`;
  const isReady = Boolean(prepared.files && (!selected.has('psd') || prepared.files.psd));
  const canExport = isApproved && selected.size > 0 && isReady && !isBusy;

  const toggle = (id: ExportFileId) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const startExport = () => {
    if (!prepared.files) return;
    create.mutate(
      { files: prepared.files, selectedFiles: ALL_FILES.filter((id) => selected.has(id)), psdOptions, onStep: setStep },
      { onSettled: () => setStep(null) },
    );
  };

  const state = agentState.data;
  const exportTeam = state?.activeTeamRun?.team === 'export' ? state.activeTeamRun : null;
  const canUpload = isExported && Boolean(exp?.selectedFiles.includes('jpg')) && !isBusy && channelUpload?.status !== 'active' && channelUpload?.status !== 'pending';
  const primaryLabel = isExporting ? (step ?? 'Exporting…') : isExported ? `Export again · ${sizeLabel}` : `Export ${selected.size} files · ${sizeLabel}`;

  return (
    <div className="scrollbar-thin flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex items-start justify-between gap-6 px-6 pt-6">
        <div>
          <h1 className="text-xl font-semibold">Export</h1>
          <p className="mt-1 max-w-2xl text-xs text-text-2">Xuất thumbnail kèm file PSD đủ layer và hồ sơ quá trình, để chứng minh với YouTube rằng thumbnail do người của bạn thiết kế.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="ghost" onClick={() => navigate(screenPath(projectId, 'evaluate'))}>
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Back to evaluate
          </Button>
          <Button variant="primary" size="lg" onClick={startExport} disabled={!canExport}>
            {isExporting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <PackageCheck className="h-4 w-4" aria-hidden />}
            {primaryLabel}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 px-6 pt-4" aria-label="AI agents for this step">
        {TEAMS.export.map((id) => (
          <AgentCard key={id} agentId={id} run={latestRun(state, id)} status={agentStatus(latestRun(state, id), state?.runningAgentId === id || exportTeam?.currentAgentId === id)} compact canRun={false} />
        ))}
        <AgentCard
          agentId="upload"
          run={latestRun(state, 'upload')}
          status={agentStatus(latestRun(state, 'upload'), state?.runningAgentId === 'upload')}
          compact
          canRun={canUpload}
          runLabel="Upload to channel"
          onRun={() => exp && upload.mutate(exp.id)}
        />
      </div>

      <div className="space-y-2 px-6 pt-3">
        {!isApproved && (
          <Banner
            tone="warning"
            action={
              <Button size="sm" onClick={() => navigate(screenPath(projectId, 'evaluate'))}>
                Go to Evaluate
              </Button>
            }
          >
            {project.approvedAt ? 'Thiết kế đã đổi sau khi duyệt. Bạn chấm và duyệt lại trước khi xuất.' : `Thiết kế chưa được duyệt. Bạn duyệt ở bước Evaluate (cần từ ${APPROVAL_THRESHOLD} điểm).`}
          </Banner>
        )}
        {prepared.error && <Banner tone="danger">Không dựng được file trong trình duyệt: {prepared.error}</Banner>}
        {(create.error || upload.error) && <Banner tone="danger">{errorMessage(create.error ?? upload.error)}</Banner>}
        {exp?.status === 'failed' && isExportCurrent && <Banner tone="danger">Lần xuất trước lỗi: {exp.errorMessage ?? 'không rõ lý do'}. Bạn bấm xuất lại.</Banner>}
        {isExported && exp && (
          <Banner
            tone="success"
            action={
              <div className="flex gap-2">
                <a className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))} href={`/api/exports/${exp.id}/download`} download={exp.zipFileName ?? undefined}>
                  <Download className="h-3.5 w-3.5" aria-hidden />
                  Download {exp.zipFileName}
                </a>
                <Button size="sm" variant="outline" onClick={() => upload.mutate(exp.id)} disabled={!canUpload}>
                  <Upload className="h-3.5 w-3.5" aria-hidden />
                  {channelUpload?.status === 'active' ? 'Uploaded' : 'Upload to channel'}
                </Button>
              </div>
            }
          >
            Exported {exp.selectedFiles.length} files · {formatBytes(exp.zipBytes ?? 0)} zip · <span className="num">{exp.zipFileName}</span>
            {channelUpload?.status === 'active' && (
              <span className="mt-0.5 block text-xs text-text-2">
                Đã đẩy lên video &quot;{project.videoTitle}&quot; · {bundle.channel.name}
                {channelUpload.isSimulated && ' (mô phỏng, chưa nối YouTube thật)'}
              </span>
            )}
          </Banner>
        )}
        {exp?.status === 'active' && isExportCurrent && !isSameChoice && <Banner tone="info">Lựa chọn đã đổi sau lần xuất trước. Bạn bấm xuất lại để có bộ file mới.</Banner>}
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,340px)_minmax(0,1fr)_minmax(0,1fr)] gap-4 p-6">
        <div className="space-y-4">
          <Card>
            {option ? <DocumentView document={option.document} width={306} ariaLabel="Final thumbnail" /> : <Skeleton className="aspect-video w-full" />}
            <dl className="mt-3 grid grid-cols-[88px_1fr] gap-y-1.5 text-xs">
              <dt className="text-text-2">Video</dt>
              <dd>{project.videoTitle || '—'}</dd>
              <dt className="text-text-2">Channel</dt>
              <dd>{bundle.channel.name}</dd>
              <dt className="text-text-2">Size</dt>
              <dd className="num text-xs">1280 × 720</dd>
              <dt className="text-text-2">Score</dt>
              <dd>
                {score ? (
                  <span className="flex items-center gap-2">
                    <span className="num text-xs">{score.total}</span>
                    <StatusDot tone={score.total >= APPROVAL_THRESHOLD ? 'success' : 'danger'} label={score.total >= APPROVAL_THRESHOLD ? 'pass' : 'below 75'} />
                  </span>
                ) : (
                  '—'
                )}
              </dd>
              <dt className="text-text-2">Owner</dt>
              <dd>{OWNER_NAME}</dd>
              <dt className="text-text-2">Designer</dt>
              <dd>{bundle.users.find((u) => u.id === project.createdBy)?.name ?? bundle.me.name}, with the AI team</dd>
              <dt className="text-text-2">Created</dt>
              <dd className="num text-xs">{formatDateTime(project.createdAt)}</dd>
            </dl>
          </Card>
          <Card>
            <h2 className="text-lg font-semibold">Proof of human work</h2>
            <p className="mb-3 text-xs text-text-2">Hồ sơ ghi đúng ai làm từng layer và từng bước. Phần AI làm không bị ghi thành người làm, nên hồ sơ đứng vững khi bị kiểm tra.</p>
            {humanWork.isLoading ? (
              <Skeleton className="h-28" />
            ) : humanWork.isError ? (
              <Banner tone="danger" action={<Button size="sm" onClick={() => void humanWork.refetch()}>Retry</Button>}>
                {errorMessage(humanWork.error)}
              </Banner>
            ) : humanWork.data ? (
              <ul className="grid grid-cols-2 gap-2">
                {[
                  [humanWork.data.originalPhotos, 'ảnh gốc do bạn tải lên'],
                  [humanWork.data.manualEdits, 'thao tác tay: di chuyển, cắt, sửa chữ, hoàn tác'],
                  [humanWork.data.decisions, 'quyết định: giữ hoặc bỏ đề xuất AI, chọn, duyệt'],
                  [humanWork.data.agentSteps, 'bước AI làm theo yêu cầu, có người duyệt'],
                ].map(([n, what]) => (
                  <li key={String(what)} className="rounded border border-border p-2.5">
                    <p className="num text-xl">{n}</p>
                    <p className="text-xs text-text-2">{what}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <h2 className="text-lg font-semibold">Design files · proof of the design process</h2>
            <p className="mb-3 text-xs text-text-2">Bộ file cho thấy thumbnail được dựng từ ảnh gốc của bạn, qua từng layer và từng bước, theo thứ tự thời gian.</p>
            <FileList rows={rows} selected={selected} onToggle={toggle} isDisabled={isBusy} />
            {!selected.has('psd') && (
              <Banner tone="warning" className="mt-3">
                Chưa chọn file PSD. Thiếu file này thì không chứng minh được quá trình thiết kế theo layer.
              </Banner>
            )}
            {prepared.isPreparing && (
              <p className="mt-2 flex items-center gap-2 text-xs text-text-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                Đang dựng PNG và PSD trong trình duyệt…
              </p>
            )}
          </Card>
          <Card>
            <h2 className="text-lg font-semibold">
              Edit history · <span className="num">{events.data?.length ?? 0}</span> steps
            </h2>
            <p className="mb-3 text-xs text-text-2">Vạch trắng: bạn làm. Vạch hồng: AI làm theo yêu cầu của bạn.</p>
            <ExportHistory events={events.data} isLoading={events.isLoading} error={events.error} onRetry={() => void events.refetch()} meId={bundle.me.id} users={bundle.users} />
          </Card>
        </div>

        <InsidePsd plan={plan} options={psdOptions} onOptions={setPsdOptions} isDisabled={isBusy || !selected.has('psd')} />
      </div>
    </div>
  );
}
