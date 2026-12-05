import { applyPatch, type DesignDocument, type DesignEvent, type DesignOption, type DocumentPatch } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, errorMessage } from '@/lib/api';
import { keys } from '@/data/keys';

export type OptionWithUndo = DesignOption & { canUndo: boolean; canRedo: boolean };
/** An edit worked out from the document as it is after a merge, or nothing to do. */
export type AfterMerge = (doc: DesignDocument) => { patch: DocumentPatch; summary: string } | null;
type Queued = { id: number; patch: DocumentPatch; summary: string } | { id: number; mergeLayerId: string; then: AfterMerge[] };
export type SaveStatus = 'saved' | 'saving' | 'offline';

let nextId = 1;
const RETRY_MS = 3000;

/**
 * Manual edits for one option. Each edit is a patch with a one-line summary; the API turns
 * it into exactly one history row. Edits are sent one at a time against the current
 * version. When the connection drops they stay in memory, the canvas keeps showing them,
 * and they are sent again when the connection is back.
 */
export function useDesignEditor(projectId: string, optionId: string | undefined) {
  const queryClient = useQueryClient();
  const option = useQuery({
    queryKey: keys.option(projectId, optionId ?? 'none'),
    queryFn: () => api.get<OptionWithUndo>(`/design-options/${optionId}`),
    enabled: Boolean(optionId),
  });
  const [queue, setQueue] = useState<Queued[]>([]);
  const [status, setStatus] = useState<SaveStatus>('saved');
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const isSending = useRef(false);
  /**
   * Edits the server has accepted. Updating the cached option can re-render before the
   * queue drops the edit, so this set is what stops the same edit being sent twice.
   */
  const savedIds = useRef(new Set<number>());

  useEffect(() => {
    setQueue([]);
    setError(null);
  }, [optionId]);

  useEffect(() => {
    const online = () => setRetryTick((t) => t + 1);
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, []);

  const server = option.data;
  // `server` is listed so the list is recomputed when a save lands (savedIds is a ref).
  const unsaved = useMemo(() => queue.filter((q) => !savedIds.current.has(q.id)), [queue, server]);
  const head = unsaved[0];

  useEffect(() => {
    if (!head || !server || !optionId || isSending.current) return;
    isSending.current = true;
    setStatus('saving');
    const request =
      'mergeLayerId' in head
        ? api.post<{ option: DesignOption; event: DesignEvent }>(`/design-options/${optionId}/layers/${head.mergeLayerId}/merge-edits`, { baseVersion: server.documentVersion })
        : api.post<{ option: DesignOption; event: DesignEvent }>(`/design-options/${optionId}/patches`, {
            baseVersion: server.documentVersion,
            patch: head.patch,
            summary: head.summary,
          });
    request
      .then((result) => {
        isSending.current = false;
        savedIds.current.add(head.id);
        setQueue((q) => {
          const rest = q.filter((x) => x.id !== head.id);
          if (!('mergeLayerId' in head)) return rest;
          // The edits that waited for the merge, worked out on the merged layer, go first.
          const latest = q.find((x) => x.id === head.id);
          const waiting = latest && 'mergeLayerId' in latest ? latest.then : head.then;
          let doc = result.option.document;
          const follow: Queued[] = [];
          for (const next of waiting) {
            const made = next(doc);
            if (!made) continue;
            try {
              doc = applyPatch(doc, made.patch);
              follow.push({ id: nextId++, ...made });
            } catch {
              // An edit that no longer fits the merged layer is dropped.
            }
          }
          return [...follow, ...rest];
        });
        queryClient.setQueryData<OptionWithUndo>(keys.option(projectId, optionId), { ...result.option, canUndo: true, canRedo: false });
        setStatus('saved');
        setError(null);
        void queryClient.invalidateQueries({ queryKey: keys.projectEvents(projectId) });
      })
      .catch((e: unknown) => {
        isSending.current = false;
        if (e instanceof ApiError && e.isNetwork) {
          setStatus('offline');
          window.setTimeout(() => setRetryTick((t) => t + 1), RETRY_MS);
          return;
        }
        setStatus('saved');
        if (e instanceof ApiError && e.code === 'DOCUMENT_VERSION_CONFLICT') {
          setQueue([]);
          setError('Thiết kế vừa đổi ở chỗ khác nên thao tác vừa rồi chưa được lưu. Đã tải bản mới nhất; bạn làm lại thao tác đó.');
          void queryClient.invalidateQueries({ queryKey: keys.option(projectId, optionId) });
          return;
        }
        setQueue((q) => q.filter((x) => x.id !== head.id));
        setError(errorMessage(e));
      });
  }, [head, server, optionId, projectId, retryTick, queryClient]);

  // Refresh option thumbnails once everything is saved.
  const isIdle = unsaved.length === 0;
  useEffect(() => {
    if (isIdle) void queryClient.invalidateQueries({ queryKey: keys.project(projectId) });
  }, [isIdle, projectId, queryClient]);

  const document: DesignDocument | null = useMemo(() => {
    if (!server) return null;
    let doc = server.document;
    for (const q of unsaved) {
      if ('mergeLayerId' in q) continue;
      try {
        doc = applyPatch(doc, q.patch);
      } catch {
        // A patch that no longer applies is dropped by the server round trip.
      }
    }
    return doc;
  }, [server, unsaved]);

  const edit = useCallback((patch: DocumentPatch, summary: string) => {
    setQueue((q) => [...q, { id: nextId++, patch, summary }]);
  }, []);

  /**
   * Merges a layer's hand edits into a new picture on the server, in turn with the other
   * edits, then makes `then` from the merged document. A merge already waiting for the same
   * layer takes the new `then` too, so a fast second line does not merge twice.
   */
  const mergeEdits = useCallback((layerId: string, then?: AfterMerge) => {
    setQueue((q) => {
      const waiting = q.find((x) => 'mergeLayerId' in x && x.mergeLayerId === layerId && !savedIds.current.has(x.id));
      if (waiting && 'mergeLayerId' in waiting) return q.map((x) => (x === waiting ? { ...waiting, then: then ? [...waiting.then, then] : waiting.then } : x));
      return [...q, { id: nextId++, mergeLayerId: layerId, then: then ? [then] : [] }];
    });
  }, []);

  const step = useMutation({
    mutationFn: (direction: 'undo' | 'redo') => api.post<{ option: DesignOption; event: DesignEvent }>(`/design-options/${optionId}/${direction}`),
    onSuccess: () => {
      setError(null);
      void queryClient.invalidateQueries({ queryKey: keys.projectAll(projectId) });
    },
    onError: (e) => setError(errorMessage(e)),
  });

  return {
    option,
    document,
    version: server?.documentVersion ?? null,
    edit,
    mergeEdits,
    mergingLayerIds: unsaved.flatMap((q) => ('mergeLayerId' in q ? [q.mergeLayerId] : [])),
    undo: () => step.mutate('undo'),
    redo: () => step.mutate('redo'),
    canUndo: Boolean(server?.canUndo) && isIdle && !step.isPending,
    canRedo: Boolean(server?.canRedo) && isIdle && !step.isPending,
    pendingCount: unsaved.length,
    status,
    error,
    clearError: () => setError(null),
  };
}

export function useChat(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { message: string; optionId: string; layerId?: string }) => api.post<unknown>(`/projects/${projectId}/chat`, body),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: keys.agentState(projectId) });
      void queryClient.invalidateQueries({ queryKey: keys.projectEvents(projectId) });
    },
  });
}
