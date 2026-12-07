import { useMutation } from '@tanstack/react-query';
import { lazy, Suspense, useEffect } from 'react';
import { api, ApiError, errorMessage } from '@/lib/api';
import { ADMIN_PATH, navigate, screenPath, useRoute, type Screen } from '@/lib/router';
import { useProject, useRecentProjects } from '@/data/use-project';
import { AppBar, Logo } from '@/components/app-bar';
import { Button } from '@/components/ui/button';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { UpdateNotice } from '@/components/update-notice';
import { KeyboardShortcutsDialog } from '@/components/keyboard-shortcuts';
import { ResourcesPage } from '@/routes/resources/ResourcesPage';
import { AuthGate } from '@/routes/account/auth-gate';
import { useAccount, useIsAccountsMode } from '@/data/use-session';

const RELOADED_KEY = 'thumbdesk:reloaded-for-update';

/**
 * A screen's code is fetched when the screen is first opened. After an update the files
 * this page knows are gone, so the fetch fails: reload once to get the new page. The flag
 * stops a reload loop when the failure has another cause.
 */
async function loadScreen<T>(load: () => Promise<T>): Promise<T> {
  try {
    const loaded = await load();
    sessionStorage.removeItem(RELOADED_KEY);
    return loaded;
  } catch (error) {
    if (!sessionStorage.getItem(RELOADED_KEY)) {
      sessionStorage.setItem(RELOADED_KEY, '1');
      window.location.reload();
    }
    throw error;
  }
}

// The editor (Konva) and the export screen (PSD writer) are loaded when first opened.
const DesignPage = lazy(() => loadScreen(() => import('@/routes/design/DesignPage')).then((m) => ({ default: m.DesignPage })));
const EvaluatePage = lazy(() => loadScreen(() => import('@/routes/evaluate/EvaluatePage')).then((m) => ({ default: m.EvaluatePage })));
const ExportPage = lazy(() => loadScreen(() => import('@/routes/export/ExportPage')).then((m) => ({ default: m.ExportPage })));
const AgentsPage = lazy(() => loadScreen(() => import('@/routes/agents/AgentsPage')).then((m) => ({ default: m.AgentsPage })));
const AccountPage = lazy(() => loadScreen(() => import('@/routes/account/AccountPage')).then((m) => ({ default: m.AccountPage })));
const TeamPage = lazy(() => loadScreen(() => import('@/routes/team/TeamPage')).then((m) => ({ default: m.TeamPage })));
const UsagePage = lazy(() => loadScreen(() => import('@/routes/usage/UsagePage')).then((m) => ({ default: m.UsagePage })));
const AdminPage = lazy(() => loadScreen(() => import('@/routes/admin/AdminPage')).then((m) => ({ default: m.AdminPage })));
const StandardsPage = lazy(() => loadScreen(() => import('@/routes/standards/StandardsPage')).then((m) => ({ default: m.StandardsPage })));

function ScreenSkeleton() {
  return (
    <div className="grid flex-1 grid-cols-3 gap-4 p-6">
      <Skeleton className="h-64" />
      <Skeleton className="h-64" />
      <Skeleton className="h-64" />
    </div>
  );
}

function FullScreenMessage({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-[52px] items-center border-b border-border bg-surface px-4">
        <Logo />
      </header>
      <div className="flex flex-1 items-center justify-center p-6">{children}</div>
    </div>
  );
}

/** "/" opens the most recent project, or makes the first one. */
function Home() {
  const recent = useRecentProjects();
  const create = useMutation({
    mutationFn: () => api.post<{ id: string }>('/projects', {}),
    onSuccess: (p) => navigate(screenPath(p.id, 'resources'), { replace: true }),
  });
  const first = recent.data?.[0];
  useEffect(() => {
    if (first) navigate(screenPath(first.id, 'resources'), { replace: true });
  }, [first]);

  return (
    <FullScreenMessage>
      {recent.isError ? (
        <ErrorState message={errorMessage(recent.error)} onRetry={() => void recent.refetch()} className="max-w-md" />
      ) : recent.data && recent.data.length === 0 ? (
        <div className="space-y-3 text-center">
          <p className="text-sm text-text-2">Chưa có dự án nào. Bạn tạo dự án đầu tiên để bắt đầu.</p>
          <Button variant="primary" onClick={() => create.mutate()} disabled={create.isPending}>
            New project
          </Button>
          {create.isError && <p className="text-xs text-danger">{errorMessage(create.error)}</p>}
        </div>
      ) : (
        <Skeleton className="h-8 w-64" />
      )}
    </FullScreenMessage>
  );
}

function ProjectShell({ projectId, screen }: { projectId: string; screen: Screen }) {
  const bundle = useProject(projectId);
  // A removed project, or a link to one that never existed: nothing to retry.
  if (bundle.error instanceof ApiError && bundle.error.code === 'NOT_FOUND') {
    return (
      <FullScreenMessage>
        <div className="space-y-3 text-center">
          <p className="text-sm text-text-2">Không tìm thấy dự án này. Có thể dự án đã được gỡ. Bạn mở dự án gần nhất để làm tiếp.</p>
          <Button onClick={() => navigate('/')}>Open recent project</Button>
        </div>
      </FullScreenMessage>
    );
  }
  if (bundle.isError) {
    return (
      <FullScreenMessage>
        <ErrorState message={errorMessage(bundle.error)} onRetry={() => void bundle.refetch()} className="max-w-md" />
      </FullScreenMessage>
    );
  }
  const data = bundle.data;
  return (
    <div className="flex h-full min-w-[1280px] flex-col">
      <AppBar projectId={projectId} fileName={data?.project.fileName ?? '…'} screen={screen} userInitials={data?.me.initials ?? ''} userName={data?.me.name ?? ''} />
      <main className="flex min-h-0 flex-1 flex-col">
        {!data ? (
          <ScreenSkeleton />
        ) : (
          <Suspense fallback={<ScreenSkeleton />}>
            {screen === 'resources' ? (
              <ResourcesPage bundle={data} />
            ) : screen === 'design' ? (
              <DesignPage bundle={data} />
            ) : screen === 'evaluate' ? (
              <EvaluatePage bundle={data} />
            ) : (
              <ExportPage bundle={data} />
            )}
          </Suspense>
        )}
      </main>
    </div>
  );
}

export function App() {
  return (
    <>
      <AuthGate>
        <Screens />
      </AuthGate>
      <UpdateNotice />
      <KeyboardShortcutsDialog />
    </>
  );
}

function NoAccess() {
  return (
    <FullScreenMessage>
      <div className="space-y-3 text-center">
        <p className="text-sm text-text-2">Tài khoản của bạn không mở được trang này. Bạn quay về dự án gần nhất.</p>
        <Button onClick={() => navigate('/')}>Open recent project</Button>
      </div>
    </FullScreenMessage>
  );
}

/** The platform admin has the Admin page and their own account; no organisation's screens. */
function PlatformAdminScreens() {
  const route = useRoute();
  const isElsewhere = route.name !== 'admin' && route.name !== 'account';
  useEffect(() => {
    if (isElsewhere) navigate(ADMIN_PATH, { replace: true });
  }, [isElsewhere]);
  return (
    <Suspense fallback={<ScreenSkeleton />}>{route.name === 'account' ? <AccountPage /> : <AdminPage />}</Suspense>
  );
}

function Screens() {
  const route = useRoute();
  const account = useAccount();
  const isAccounts = useIsAccountsMode();
  if (account?.role === 'platform_admin') return <PlatformAdminScreens />;
  if (route.name === 'admin') return <NoAccess />;
  if (route.name === 'team') {
    if (!isAccounts || account?.role !== 'org_owner') return <NoAccess />;
    return (
      <Suspense fallback={<ScreenSkeleton />}>
        <TeamPage />
      </Suspense>
    );
  }
  if (route.name === 'usage') {
    if (!isAccounts || !account) return <NoAccess />;
    return (
      <Suspense fallback={<ScreenSkeleton />}>
        <UsagePage />
      </Suspense>
    );
  }
  if (route.name === 'home') return <Home />;
  if (route.name === 'standards') {
    return (
      <Suspense fallback={<ScreenSkeleton />}>
        <StandardsPage standardId={route.standardId} />
      </Suspense>
    );
  }
  if (route.name === 'agents') {
    return (
      <Suspense fallback={<ScreenSkeleton />}>
        <AgentsPage agentId={route.agentId} />
      </Suspense>
    );
  }
  if (route.name === 'account') {
    return (
      <Suspense fallback={<ScreenSkeleton />}>
        <AccountPage />
      </Suspense>
    );
  }
  if (route.name === 'not-found') {
    return (
      <FullScreenMessage>
        <div className="space-y-3 text-center">
          <p className="text-sm text-text-2">Không có trang này. Bạn quay về dự án gần nhất.</p>
          <Button onClick={() => navigate('/')}>Open recent project</Button>
        </div>
      </FullScreenMessage>
    );
  }
  return <ProjectShell key={route.projectId} projectId={route.projectId} screen={route.screen} />;
}
