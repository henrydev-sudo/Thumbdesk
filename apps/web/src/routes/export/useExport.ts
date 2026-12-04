import {
  buildPsdPlan,
  type AgentRun,
  type ChannelUpload,
  type DesignOption,
  type Export,
  type ExportFileId,
  type HumanWork,
  type OptionLabel,
  type ProjectBundle,
  type PsdOptions,
  type PsdPlanEntry,
  type TeamRun,
} from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, uploadBinary } from '@/lib/api';
import { loadAssets, loadDocumentAssets, type Assets } from '@/canvas/assets';
import { renderPng } from '@/canvas/render';
import { keys } from '@/data/keys';
import { useNameMaps } from '@/data/use-project';
import { buildPsd, type PsdSources } from './build-psd';

export type LatestExport = { export: Export | null; upload: ChannelUpload | null };

export function useLatestExport(projectId: string) {
  return useQuery({
    queryKey: keys.latestExport(projectId),
    queryFn: () => api.get<LatestExport>(`/projects/${projectId}/exports/latest`),
    refetchInterval: (q) => (q.state.data?.export?.status === 'pending' || q.state.data?.upload?.status === 'pending' ? 400 : false),
  });
}

export function useHumanWork(projectId: string) {
  return useQuery({ queryKey: keys.humanWork(projectId), queryFn: () => api.get<HumanWork>(`/projects/${projectId}/human-work`) });
}

/** The PSD layer list, from the same function the PSD writer uses. */
export function usePsdPlan(bundle: ProjectBundle, option: DesignOption | undefined, psdOptions: PsdOptions): PsdPlanEntry[] {
  const names = useNameMaps(bundle);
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
    });
  }, [bundle, option, psdOptions, names]);
}

export type Prepared = { png: Blob; jpgEstimate: Blob; psd: Blob | null };

async function loadSources(bundle: ProjectBundle, option: DesignOption): Promise<PsdSources> {
  const [assets, originals, ...others] = await Promise.all([
    loadDocumentAssets(option.document),
    loadAssets(bundle.sourceImages.map((s) => s.fileId)),
    ...bundle.options.filter((o) => o.id !== option.id).map(async (o) => [o.label, { document: o.document, assets: await loadDocumentAssets(o.document) }] as const),
  ]);
  const merged: Map<string, ImageBitmap> = new Map([...originals, ...assets]);
  const optionDocuments: PsdSources['optionDocuments'] = {};
  for (const [label, value] of others as Array<readonly [OptionLabel, { document: DesignOption['document']; assets: Assets }]>) optionDocuments[label] = value;
  return { document: option.document, assets: merged, sourceImages: bundle.sourceImages, optionDocuments };
}

/**
 * Makes the browser-side files before export so the file list can show real sizes: the
 * 1280 × 720 PNG, a JPG size estimate (the server makes the real JPG), and design.psd.
 */
export function usePreparedFiles(bundle: ProjectBundle, option: DesignOption | undefined, plan: PsdPlanEntry[], includePsd: boolean) {
  const [state, setState] = useState<{ files: Prepared | null; isPreparing: boolean; error: string | null }>({ files: null, isPreparing: false, error: null });
  const latest = useRef({ bundle, option, plan });
  latest.current = { bundle, option, plan };
  // Rebuild only when something that ends up in the files changes, not on every refetch.
  const key = option ? [option.id, option.documentVersion, includePsd, plan.map((e) => e.psdName + e.isHidden).join('|'), bundle.sourceImages.map((s) => s.id).join(',')].join(':') : '';
  useEffect(() => {
    const { bundle, option, plan } = latest.current;
    if (!option) return;
    let isCancelled = false;
    setState((s) => ({ ...s, isPreparing: true, error: null }));
    const timer = window.setTimeout(() => {
      (async () => {
        const sources = await loadSources(bundle, option);
        const png = await renderPng(option.document, sources.assets);
        const bitmap = await createImageBitmap(png);
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
        const jpgEstimate = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
        const psd = includePsd ? await buildPsd(plan, sources) : null;
        return { png, jpgEstimate, psd };
      })()
        .then((files) => !isCancelled && setState({ files, isPreparing: false, error: null }))
        .catch((e: unknown) => !isCancelled && setState({ files: null, isPreparing: false, error: e instanceof Error ? e.message : 'Không dựng được file.' }));
    }, 150);
    return () => {
      isCancelled = true;
      window.clearTimeout(timer);
    };
  }, [key, includePsd]);
  return state;
}

export function useCreateExport(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { files: Prepared; selectedFiles: ExportFileId[]; psdOptions: PsdOptions; onStep: (step: string) => void }) => {
      input.onStep('Uploading thumbnail.png');
      const composite = await uploadBinary<{ id: string }>('/files?kind=png', input.files.png);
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
        compositeFileId: composite.id,
        ...(psdFileId ? { psdFileId } : {}),
      });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: keys.latestExport(projectId) });
      void queryClient.invalidateQueries({ queryKey: keys.agentState(projectId) });
    },
  });
}

export function useChannelUpload(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (exportId: string) => api.post<AgentRun>(`/exports/${exportId}/channel-uploads`),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: keys.agentState(projectId) });
      window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: keys.latestExport(projectId) }), 300);
    },
  });
}
