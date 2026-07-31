import { HashRouter, Routes, Route } from 'react-router-dom';
import MainLayout from './layouts/MainLayout';
import Dashboard from './views/Dashboard';
import ProjectDetail from './views/ProjectDetail';
import SubmissionView from './views/SubmissionView';
import CleanupQueue from './views/CleanupQueue';
import AuditView from './views/AuditView';

function App() {
  return (
    <HashRouter>
      <MainLayout>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/project/:projectId" element={<ProjectDetail />} />
          <Route path="/project/:projectId/audit" element={<AuditView />} />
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
