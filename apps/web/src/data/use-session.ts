import type { Account, SessionInfo } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const sessionKey = ['auth', 'session'] as const;

/** Who is signed in, or nobody (accounts mode). Single-user mode always has the one account. */
export function useSessionInfo() {
  return useQuery({ queryKey: sessionKey, queryFn: () => api.get<SessionInfo>('/auth/session'), staleTime: 60_000 });
}

/** The signed-in account; the auth gate only renders the app once there is one. */
export function useAccount(): Account | null {
  return useSessionInfo().data?.account ?? null;
}

export function useIsAccountsMode(): boolean {
  return useSessionInfo().data?.mode === 'accounts';
}

/** After sign-in or sign-out nothing cached may leak between people: start from an empty cache. */
export function resetForNewSession(queryClient: QueryClient, info: SessionInfo | null): void {
  // The session query itself stays: the auth gate is subscribed to it.
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== sessionKey[0] });
  if (info) queryClient.setQueryData(sessionKey, info);
  else void queryClient.invalidateQueries({ queryKey: sessionKey });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<void>('/auth/logout', {}),
    onSettled: () => {
      resetForNewSession(queryClient, null);
      window.history.replaceState(null, '', '/');
    },
  });
}

/** A changed account (password, two-step sign-in) replaces the cached one; notices stay. */
export function setAccount(queryClient: QueryClient, account: Account): void {
  queryClient.setQueryData<SessionInfo>(sessionKey, (old) => (old ? { ...old, account } : old));
}
