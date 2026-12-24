import { lazy, Suspense } from 'react';
import { HashRouter, Routes, Route } from 'react-router-dom';
import { useStore } from './store/useStore';
import AccessGate from './components/AccessGate';
import IdentityGate from './components/IdentityGate';
import MainLayout from './layouts/MainLayout';
import Dashboard from './views/Dashboard';
import ProjectDetail from './views/ProjectDetail';
import SubmissionView from './views/SubmissionView';
import DesignCalendar from './views/DesignCalendar';
// The audit generator reads uploaded material to fill the Design Change sheets,
// so it carries pdf.js. Split out of the initial download.
const AuditView = lazy(() => import('./views/AuditView'));

function Site() {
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
        </Routes>
      </MainLayout>
    </HashRouter>
  );
}

function App() {
  return (
    <AccessGate>
      <Site />
    </AccessGate>
  );
}

export default App;
