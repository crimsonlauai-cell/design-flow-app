import { lazy, Suspense } from 'react';
import { HashRouter, Routes, Route } from 'react-router-dom';
import { useStore } from './store/useStore';
import IdentityGate from './components/IdentityGate';
import MainLayout from './layouts/MainLayout';
import Dashboard from './views/Dashboard';
import ProjectDetail from './views/ProjectDetail';
import SubmissionView from './views/SubmissionView';
import CleanupQueue from './views/CleanupQueue';
import DesignCalendar from './views/DesignCalendar';
// The audit generator reads uploaded material to fill the Design Change sheets,
// so it carries pdf.js. Split out of the initial download.
const AuditView = lazy(() => import('./views/AuditView'));

function App() {
  const signedIn = useStore((s) => s.signedIn);

  // Nothing is reachable until someone has said who they are — otherwise their
  // uploads would be filed under an empty owner.
  if (!signedIn) return <IdentityGate />;

  return (
    <HashRouter>
      <MainLayout>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/calendar" element={<DesignCalendar />} />
          <Route path="/project/:projectId" element={<ProjectDetail />} />
          <Route
            path="/project/:projectId/audit"
            element={
              <Suspense fallback={null}>
                <AuditView />
              </Suspense>
            }
          />
          <Route
            path="/project/:projectId/package/:packageId/submission/:submissionId"
            element={<SubmissionView />}
          />
          <Route path="/cleanup" element={<CleanupQueue />} />
        </Routes>
      </MainLayout>
    </HashRouter>
  );
}

export default App;
