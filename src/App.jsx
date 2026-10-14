import { lazy, Suspense, useEffect, useState } from 'react';
import { HashRouter, Routes, Route } from 'react-router-dom';
import { useStore } from './store/useStore';
import IdentityGate from './components/IdentityGate';
import MainLayout from './layouts/MainLayout';
import Dashboard from './views/Dashboard';
import ProjectDetail from './views/ProjectDetail';
import SubmissionView from './views/SubmissionView';
import CleanupQueue from './views/CleanupQueue';
import AdminUsers from './views/AdminUsers';
import { apiRequest } from './lib/api';
// The audit generator reads uploaded material to fill the Design Change sheets,
// so it carries pdf.js. Split out of the initial download.
const AuditView = lazy(() => import('./views/AuditView'));

function App() {
  const signedIn = useStore((s) => s.signedIn);
  const signOut = useStore((s) => s.signOut);
  const refreshUser = useStore((s) => s.refreshUser);
  const [checkingSession, setCheckingSession] = useState(signedIn);

  useEffect(() => {
    let active = true;
    if (!signedIn) {
      setCheckingSession(false);
      return () => {
        active = false;
      };
    }
    setCheckingSession(true);
    apiRequest('/api/me')
      .then(({ user }) => {
        if (active) refreshUser(user);
      })
      .catch(() => {
        if (active) signOut();
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, [signedIn, refreshUser, signOut]);

  // Require a valid API-backed account before showing project data.
  if (checkingSession) return null;
  if (!signedIn) return <IdentityGate />;

  return (
    <HashRouter>
      <MainLayout>
        <Routes>
          <Route path="/" element={<Dashboard />} />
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
          <Route path="/admin/users" element={<AdminUsers />} />
        </Routes>
      </MainLayout>
    </HashRouter>
  );
}

export default App;
