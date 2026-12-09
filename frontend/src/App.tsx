import { lazy, Suspense, type ComponentType } from 'react';
import { CloudOff } from 'lucide-react';
import type { NavTab } from './types/domain';
import { OrbitProvider, useOrbit } from './app/OrbitContext';
import { Shell } from './app/Shell';
import { LoginScreen } from './app/LoginScreen';
import { Button, EmptyState, Skeleton } from './ui';

const VIEWS: Record<NavTab, ComponentType> = {
  overview: lazy(() => import('./views/OverviewView')),
  'paid-ads': lazy(() => import('./views/PaidAdsView')),
  'whatsapp-leads': lazy(() => import('./views/WhatsAppLeadsView')),
  'content-monitor': lazy(() => import('./views/ContentStudioView')),
  'growth-intel': lazy(() => import('./views/GrowthLabView')),
  automations: lazy(() => import('./views/AutomationsView')),
  library: lazy(() => import('./views/LibraryView')),
};
const ProfileDialog = lazy(() => import('./views/ProfileDialog'));
const AddProjectDialog = lazy(() => import('./views/AddProjectDialog'));
const ChannelsDialog = lazy(() => import('./views/ChannelsDialog'));

function ViewSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="بيحمّل">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-80 w-full" />
    </div>
  );
}

function Screens() {
  const { state, tab, dialog, project } = useOrbit();
  if (!state.isAuthenticated) return <LoginScreen />;
  const View = VIEWS[tab];
  return (
    <Shell>
      <Suspense fallback={<ViewSkeleton />}>
        {/* Remount per project so drafts and selections never leak between brands */}
        <View key={`${tab}:${state.activeProjectId}`} />
      </Suspense>
      <Suspense fallback={null}>
        {dialog === 'profile' && <ProfileDialog />}
        {dialog === 'add-project' && <AddProjectDialog />}
        {dialog === 'channels' && project && <ChannelsDialog />}
      </Suspense>
    </Shell>
  );
}

export function App() {
  return (
    <OrbitProvider
      loading={
        <div className="mx-auto max-w-5xl px-6 pt-20">
          <ViewSkeleton />
        </div>
      }
      failed={(message, retry) => (
        <div className="grid min-h-dvh place-items-center">
          <EmptyState icon={CloudOff} title="مش عارفين نوصل للسيرفر" action={<Button variant="primary" onClick={retry}>جرّب تاني</Button>}>
            {message}
          </EmptyState>
        </div>
      )}
    >
      <Screens />
    </OrbitProvider>
  );
}

export default App;
