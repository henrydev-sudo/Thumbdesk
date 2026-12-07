import { ACTIVE_AGENT_IDS, type ActiveAgentId } from '@thumbdesk/shared';
import { useCallback, useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

/** Tiny history router: four screens per project, the Standards and Agents pages do not need a routing library. */
export const SCREENS = ['resources', 'design', 'evaluate', 'export'] as const;
export type Screen = (typeof SCREENS)[number];

export type Route =
  | { name: 'home' }
  | { name: 'project'; projectId: string; screen: Screen }
  | { name: 'standards'; standardId: string | null }
  | { name: 'agents'; agentId: ActiveAgentId | null }
  | { name: 'account' }
  | { name: 'team' }
  | { name: 'usage' }
  | { name: 'admin' }
  | { name: 'not-found' };

function subscribe(onChange: () => void): () => void {
  window.addEventListener('popstate', onChange);
  return () => window.removeEventListener('popstate', onChange);
}

function getPath(): string {
  return window.location.pathname;
}

export function parseRoute(path: string): Route {
  if (path === '/' || path === '') return { name: 'home' };
  if (/^\/account\/?$/.test(path)) return { name: 'account' };
  if (/^\/team\/?$/.test(path)) return { name: 'team' };
  if (/^\/usage\/?$/.test(path)) return { name: 'usage' };
  if (/^\/admin\/?$/.test(path)) return { name: 'admin' };
  const standards = /^\/standards(?:\/([0-9a-f-]{36}))?\/?$/.exec(path);
  if (standards) return { name: 'standards', standardId: standards[1] ?? null };
  const agents = /^\/agents(?:\/([a-z]+))?\/?$/.exec(path);
  if (agents) {
    if (!agents[1]) return { name: 'agents', agentId: null };
    const agentId = ACTIVE_AGENT_IDS.find((id) => id === agents[1]);
    return agentId ? { name: 'agents', agentId } : { name: 'not-found' };
  }
  const match = /^\/projects\/([0-9a-f-]{36})(?:\/([a-z]+))?\/?$/.exec(path);
  if (!match?.[1]) return { name: 'not-found' };
  const screen = (match[2] ?? 'resources') as Screen;
  if (!SCREENS.includes(screen)) return { name: 'not-found' };
  return { name: 'project', projectId: match[1], screen };
}

/** The current path, updated on navigation. */
export function usePath(): string {
  return useSyncExternalStore(subscribe, getPath);
}

export function useRoute(): Route {
  const path = useSyncExternalStore(subscribe, getPath);
  return parseRoute(path);
}

export function navigate(to: string, options: { replace?: boolean } = {}): void {
  if (to === window.location.pathname + window.location.search) return;
  if (options.replace) window.history.replaceState(null, '', to);
  else window.history.pushState(null, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}

export function screenPath(projectId: string, screen: Screen): string {
  return `/projects/${projectId}/${screen}`;
}

/** The Standards page; `from` is the project to go back to. */
export function standardsPath(standardId?: string | null, from?: string | null): string {
  return `/standards${standardId ? `/${standardId}` : ''}${from ? `?from=${from}` : ''}`;
}

/** The Agents page; `from` is the project to go back to. */
export function agentsPath(agentId?: ActiveAgentId | null, from?: string | null): string {
  return `/agents${agentId ? `/${agentId}` : ''}${from ? `?from=${from}` : ''}`;
}

/** The signed-in person's account page; `from` is the project to go back to. */
export function accountPath(from?: string | null): string {
  return `/account${from ? `?from=${from}` : ''}`;
}

/** The owner's Team page; `from` is the project to go back to. */
export function teamPath(from?: string | null): string {
  return `/team${from ? `?from=${from}` : ''}`;
}

export const ADMIN_PATH = '/admin';

/** What the person (or, for the owner, the organisation) spent in credits; `from` is the project to go back to. */
export function usagePath(from?: string | null): string {
  return `/usage${from ? `?from=${from}` : ''}`;
}

export function useSearchParam(name: string): string | null {
  const search = useSyncExternalStore(subscribe, () => window.location.search);
  return new URLSearchParams(search).get(name);
}

export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const handle = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      onClick?.(event);
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      navigate(href);
    },
    [href, onClick],
  );
  return <a href={href} onClick={handle} {...rest} />;
}
