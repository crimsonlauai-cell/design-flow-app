import { useEffect, useState } from 'react';
import { useStore } from '../store/useStore';

/**
 * Resolve a project by code for a detail page. Uses what the dashboard already
 * loaded, otherwise asks the API (a bookmarked project page opens cold).
 * `loading` is true until we know whether it exists, so a page can wait instead
 * of flashing "Project Not Found".
 */
export function useProject(projectId) {
  const cached = useStore((s) => s.projectsById[projectId]);
  const loadProject = useStore((s) => s.loadProject);
  const [result, setResult] = useState({ id: null, missing: false, error: '' });

  useEffect(() => {
    if (cached) return undefined;
    let live = true;
    loadProject(projectId)
      .then((project) => live && setResult({ id: projectId, missing: !project, error: '' }))
      .catch((e) => live && setResult({ id: projectId, missing: false, error: e.message }));
    return () => {
      live = false;
    };
  }, [projectId, cached, loadProject]);

  if (cached) return { project: cached, loading: false, error: '' };
  if (result.id === projectId) return { project: null, loading: false, error: result.error };
  return { project: null, loading: true, error: '' };
}
