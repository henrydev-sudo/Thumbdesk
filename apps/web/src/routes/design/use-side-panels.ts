import { useCallback, useEffect, useState } from 'react';

/** Below this window width the side columns are narrower and at most one of History and AI team is open (docs/08 #13). */
export const NARROW_QUERY = '(max-width: 1439px)';
const HISTORY_KEY = 'thumbdesk.historyOpen';
const AI_TEAM_KEY = 'thumbdesk.aiTeamOpen';

function isNarrowNow(): boolean {
  return window.matchMedia(NARROW_QUERY).matches;
}

function stored(key: string): boolean | null {
  const value = window.localStorage.getItem(key);
  return value === '1' ? true : value === '0' ? false : null;
}

/**
 * Which side columns of the Design screen are open. History starts closed. The AI team
 * starts open on a wide window and folded to a rail on a narrow one. On a narrow window
 * opening one of them folds the other, so the canvas keeps at least half the width.
 */
export function useSidePanels() {
  const [isNarrow, setIsNarrow] = useState(isNarrowNow);
  const [isHistoryOpen, setHistoryOpen] = useState(() => stored(HISTORY_KEY) ?? false);
  const [isAiTeamOpen, setAiTeamOpen] = useState(() => {
    const narrow = isNarrowNow();
    const history = stored(HISTORY_KEY) ?? false;
    return narrow && history ? false : (stored(AI_TEAM_KEY) ?? !narrow);
  });

  useEffect(() => {
    const query = window.matchMedia(NARROW_QUERY);
    const onChange = () => setIsNarrow(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  // A window made narrow while both are open keeps the AI team, which may hold a proposal.
  useEffect(() => {
    if (isNarrow && isHistoryOpen && isAiTeamOpen) setHistoryOpen(false);
  }, [isNarrow, isHistoryOpen, isAiTeamOpen]);
  useEffect(() => window.localStorage.setItem(HISTORY_KEY, isHistoryOpen ? '1' : '0'), [isHistoryOpen]);
  useEffect(() => window.localStorage.setItem(AI_TEAM_KEY, isAiTeamOpen ? '1' : '0'), [isAiTeamOpen]);

  const showHistory = useCallback(
    (isOpen: boolean) => {
      setHistoryOpen(isOpen);
      if (isOpen && isNarrow) setAiTeamOpen(false);
    },
    [isNarrow],
  );
  const showAiTeam = useCallback(
    (isOpen: boolean) => {
      setAiTeamOpen(isOpen);
      if (isOpen && isNarrow) setHistoryOpen(false);
    },
    [isNarrow],
  );
  return { isNarrow, isHistoryOpen, isAiTeamOpen, showHistory, showAiTeam };
}
