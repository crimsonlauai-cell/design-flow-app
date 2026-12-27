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
import PdfTab from './views/PdfTab';
// The audit generator reads uploaded material to fill the Design Change sheets,
// so it carries pdf.js. Split out of the initial download.
const AuditView = lazy(() => import('./views/AuditView'));

function Pages() {
  return (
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
  );
}

function Site() {
  const signedIn = useStore((s) => s.signedIn);

  // Nothing is reachable until someone has said who they are — otherwise their
  // uploads would be filed under an empty owner.
  if (!signedIn) return <IdentityGate />;

  return (
    <HashRouter>
      <Routes>
        {/* A PDF in its own tab: the whole window, no site header. */}
        <Route path="/open" element={<PdfTab />} />
        <Route path="*" element={<Pages />} />
      </Routes>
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
