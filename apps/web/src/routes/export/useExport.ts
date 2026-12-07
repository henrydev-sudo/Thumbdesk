import {
  buildPsdPlan,
  YOUTUBE_IMAGE_FORMATS,
  YOUTUBE_IMAGE_SIZES,
  youtubeImagePath,
  type DesignOption,
  type Export,
  type ExportFileId,
  type HumanWork,
  type OrgFont,
  type OptionLabel,
  type ProjectBundle,
  type PsdOptions,
  type PsdPlanEntry,
  type TeamRun,
  type YoutubeImageOptions,
  type YoutubeImageSize,
} from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, uploadBinary } from '@/lib/api';
import { loadAssets, loadDocumentAssets, type Assets } from '@/canvas/assets';
import { renderPng } from '@/canvas/render';
import { keys } from '@/data/keys';
import { useNameMaps } from '@/data/use-project';
import { useOrgFonts } from '@/data/use-org-fonts';
import { buildPsd, type PsdSources } from './build-psd';

export function useLatestExport(projectId: string) {
  return useQuery({
    queryKey: keys.latestExport(projectId),
    queryFn: () => api.get<Export | null>(`/projects/${projectId}/exports/latest`),
    refetchInterval: (q) => (q.state.data?.status === 'pending' ? 400 : false),
  });
}

export function useHumanWork(projectId: string) {
  return useQuery({ queryKey: keys.humanWork(projectId), queryFn: () => api.get<HumanWork>(`/projects/${projectId}/human-work`) });
}

/** The PSD layer list, from the same function the PSD writer uses. */
export function usePsdPlan(bundle: ProjectBundle, option: DesignOption | undefined, psdOptions: PsdOptions): PsdPlanEntry[] {
  const names = useNameMaps(bundle);
  const orgFonts = useOrgFonts().data;
  return useMemo(() => {
    if (!option) return [];
    return buildPsdPlan({
      document: option.document,
      psdOptions,
      rejectedOptions: bundle.options.filter((o) => o.id !== option.id).map((o) => o.label),
      sourceImages: bundle.sourceImages,
      names: { ...names, designerName: bundle.me.name },
      viewerUserId: bundle.me.id,
      decidedByName: bundle.users.find((u) => u.id === bundle.project.approvedBy)?.name ?? bundle.me.name,
      orgFonts,
    });
  }, [bundle, option, psdOptions, names, orgFonts]);
}

/**
 * png and hdPng are the flattened design at 1280 × 720 and, when chosen, 1920 × 1080.
 * youtubeEstimates: bytes per image for YouTube before the server fits it under the size
 * target (browser JPG at high quality, lossless PNG), keyed by zip path.
 */
export type Prepared = { png: Blob; hdPng: Blob | null; youtubeEstimates: Record<string, number>; psd: Blob | null };

const SIZE_SCALE: Record<YoutubeImageSize, number> = { '1280x720': 1, '1920x1080': YOUTUBE_IMAGE_SIZES['1920x1080'].width / YOUTUBE_IMAGE_SIZES['1280x720'].width };

async function estimateSizes(png: Blob, size: YoutubeImageSize): Promise<Record<string, number>> {
  const bitmap = await createImageBitmap(png);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  const jpg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
  const out: Record<string, number> = {};
  for (const format of YOUTUBE_IMAGE_FORMATS) out[youtubeImagePath(size, format)] = format === 'jpg' ? jpg.size : png.size;
  return out;
}

async function loadSources(bundle: ProjectBundle, option: DesignOption, orgFonts: readonly OrgFont[]): Promise<PsdSources> {
  const [assets, originals, ...others] = await Promise.all([
    loadDocumentAssets(option.document),
    loadAssets(bundle.sourceImages.map((s) => s.fileId)),
    ...bundle.options.filter((o) => o.id !== option.id).map(async (o) => [o.label, { document: o.document, assets: await loadDocumentAssets(o.document) }] as const),
  ]);
  const merged: Map<string, ImageBitmap> = new Map([...originals, ...assets]);
  const optionDocuments: PsdSources['optionDocuments'] = {};
  for (const [label, value] of others as Array<readonly [OptionLabel, { document: DesignOption['document']; assets: Assets }]>) optionDocuments[label] = value;
  return { document: option.document, assets: merged, sourceImages: bundle.sourceImages, optionDocuments, orgFonts };
}

/**
 * Makes the browser-side files before export so the file list can show real sizes: the
 * 1280 × 720 PNG, a JPG size estimate (the server makes the real JPG), and design.psd.
 */
export function usePreparedFiles(bundle: ProjectBundle, option: DesignOption | undefined, plan: PsdPlanEntry[], includePsd: boolean, youtubeSizes: readonly YoutubeImageSize[]) {
  const [state, setState] = useState<{ files: Prepared | null; isPreparing: boolean; error: string | null }>({ files: null, isPreparing: false, error: null });
  // Uploaded fonts give the PSD text layers their PostScript names (docs/04).
  const orgFonts = useOrgFonts().data ?? [];
  const latest = useRef({ bundle, option, plan, orgFonts });
  latest.current = { bundle, option, plan, orgFonts };
  // Rebuild only when something that ends up in the files changes, not on every refetch.
  const includeHd = youtubeSizes.includes('1920x1080');
  const key = option ? [option.id, option.documentVersion, includePsd, includeHd, plan.map((e) => e.psdName + e.isHidden).join('|'), bundle.sourceImages.map((s) => s.id).join(','), orgFonts.map((f) => f.ref).join(',')].join(':') : '';
  useEffect(() => {
    const { bundle, option, plan, orgFonts } = latest.current;
    if (!option) return;
    let isCancelled = false;
    setState((s) => ({ ...s, isPreparing: true, error: null }));
    const timer = window.setTimeout(() => {
      (async () => {
        const sources = await loadSources(bundle, option, orgFonts);
        const png = await renderPng(option.document, sources.assets);
        const hdPng = includeHd ? await renderPng(option.document, sources.assets, SIZE_SCALE['1920x1080']) : null;
        const youtubeEstimates = { ...(await estimateSizes(png, '1280x720')), ...(hdPng ? await estimateSizes(hdPng, '1920x1080') : {}) };
        const psd = includePsd ? await buildPsd(plan, sources) : null;
        return { png, hdPng, youtubeEstimates, psd };
      })()
        .then((files) => !isCancelled && setState({ files, isPreparing: false, error: null }))
        .catch((e: unknown) => !isCancelled && setState({ files: null, isPreparing: false, error: e instanceof Error ? e.message : 'Không dựng được file.' }));
    }, 150);
    return () => {
      isCancelled = true;
      window.clearTimeout(timer);
    };
  }, [key, includePsd, includeHd]);
  return state;
}

export function useCreateExport(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { files: Prepared; selectedFiles: ExportFileId[]; psdOptions: PsdOptions; youtubeOptions: YoutubeImageOptions; onStep: (step: string) => void }) => {
      input.onStep('Uploading thumbnail.png');
      const composite = await uploadBinary<{ id: string }>('/files?kind=png', input.files.png);
      let hdCompositeFileId: string | undefined;
      if (input.selectedFiles.includes('youtube') && input.youtubeOptions.sizes.includes('1920x1080')) {
        if (!input.files.hdPng) throw new Error('Ảnh 1920 × 1080 chưa dựng xong.');
        input.onStep('Uploading the 1920 × 1080 image');
        hdCompositeFileId = (await uploadBinary<{ id: string }>('/files?kind=png', input.files.hdPng)).id;
      }
      let psdFileId: string | undefined;
      if (input.selectedFiles.includes('psd')) {
        if (!input.files.psd) throw new Error('design.psd chưa dựng xong.');
        input.onStep('Uploading design.psd');
        psdFileId = (await uploadBinary<{ id: string }>('/files?kind=psd', input.files.psd)).id;
      }
      input.onStep('Starting the export team');
      return api.post<{ export: Export; teamRun: TeamRun }>(`/projects/${projectId}/exports`, {
        selectedFiles: input.selectedFiles,
        psdOptions: input.psdOptions,
        youtubeOptions: input.youtubeOptions,
        compositeFileId: composite.id,
        ...(hdCompositeFileId ? { hdCompositeFileId } : {}),
        ...(psdFileId ? { psdFileId } : {}),
      });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: keys.latestExport(projectId) });
      void queryClient.invalidateQueries({ queryKey: keys.agentState(projectId) });
    },
  });
}
