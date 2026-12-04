import type { DesignDocument } from '@thumbdesk/shared';
import { useEffect, useMemo, useState } from 'react';
import { documentFileIds, documentFonts, loadAssets, loadFonts, type Assets } from './assets';

type State = { assets: Assets | null; error: string | null; key: string };

/** Loads the images and fonts a document needs. Keeps the previous assets while new ones load. */
export function useDocumentAssets(doc: DesignDocument | null | undefined): { assets: Assets | null; isLoading: boolean; error: string | null } {
  const key = useMemo(() => (doc ? [...documentFileIds(doc), '|', ...documentFonts(doc)].join(',') : ''), [doc]);
  const [state, setState] = useState<State>({ assets: null, error: null, key: '' });

  useEffect(() => {
    if (!doc) return;
    let isCancelled = false;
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
  }, [key]);

  return { assets: state.assets, isLoading: state.key !== key, error: state.error };
}
