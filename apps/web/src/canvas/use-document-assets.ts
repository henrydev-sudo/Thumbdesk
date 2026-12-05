import type { DesignDocument } from '@thumbdesk/shared';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { documentFileIds, documentFonts, loadAssets, loadFonts, type Assets } from './assets';

type State = { assets: Assets | null; error: string | null; key: string };

/**
 * Counts "Try again" presses. One press reloads every view on the page, so the option
 * thumbnails and the phone preview recover together with the canvas that has the button.
 */
let reloadCount = 0;
const reloadListeners = new Set<() => void>();

function subscribeToReload(listener: () => void): () => void {
  reloadListeners.add(listener);
  return () => reloadListeners.delete(listener);
}

function reloadAssets(): void {
  reloadCount += 1;
  for (const listener of reloadListeners) listener();
}

/**
 * Loads the images and fonts a document needs. Keeps the previous assets while new ones load.
 * `retry` loads again after a failure: a failed image is not cached, so it is fetched anew.
 */
export function useDocumentAssets(doc: DesignDocument | null | undefined): { assets: Assets | null; isLoading: boolean; error: string | null; retry: () => void } {
  const key = useMemo(() => (doc ? [...documentFileIds(doc), '|', ...documentFonts(doc)].join(',') : ''), [doc]);
  const [state, setState] = useState<State>({ assets: null, error: null, key: '' });
  const attempt = useSyncExternalStore(subscribeToReload, () => reloadCount);

  useEffect(() => {
    if (!doc) return;
    let isCancelled = false;
    // A new attempt starts clean, so the view shows loading instead of the old error.
    setState((s) => (s.error ? { ...s, error: null } : s));
    Promise.all([loadAssets(documentFileIds(doc)), loadFonts(documentFonts(doc))])
      .then(([assets]) => {
        if (!isCancelled) setState({ assets, error: null, key });
      })
      .catch((e: unknown) => {
        if (!isCancelled) setState((s) => ({ ...s, error: e instanceof Error ? e.message : 'Không tải được ảnh.', key }));
      });
    return () => {
      isCancelled = true;
    };
    // `key` captures everything in `doc` that needs loading, so `doc` itself is not a dependency.
  }, [key, attempt]);

  return { assets: state.assets, isLoading: state.key !== key, error: state.error, retry: reloadAssets };
}
