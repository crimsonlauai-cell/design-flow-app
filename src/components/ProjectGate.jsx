import { Link } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';

export function ProjectLoading() {
  return <p className="py-20 text-center text-sm text-slate-500">Loading project…</p>;
}

/** Shown when a project does not exist, or could not be fetched (`error`). */
export function ProjectUnavailable({ error }) {
  return (
    <div className="py-20 text-center">
      <AlertCircle className="mx-auto mb-4 h-12 w-12 text-slate-300" />
      <h2 className="text-xl font-bold text-slate-700">{error ? 'Could not load the project' : 'Project Not Found'}</h2>
      {error && <p className="mt-1 text-sm text-slate-500">{error}</p>}
      <Link to="/" className="mt-2 inline-block text-brand hover:underline">
        Return to Dashboard
      </Link>
    </div>
  );
}
