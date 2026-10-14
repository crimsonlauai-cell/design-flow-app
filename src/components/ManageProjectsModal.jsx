import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Badge, Button, Modal } from './ui';
import Pagination from './Pagination';
import SearchInput from './SearchInput';
import { DASHBOARD_FILTER, PAGE_SIZE, fetchManageProjects, pageCountOf, setProjectShown } from '../lib/projects';

const FILTERS = [
  { key: 'all', label: 'All', show: undefined },
  { key: 'shown', label: 'Shown', show: 1 },
  { key: 'hidden', label: 'Hidden', show: 0 },
];

function Switch({ checked, busy, label, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={busy}
      onClick={onChange}
      className={clsx(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-60',
        checked ? 'bg-brand' : 'bg-slate-300'
      )}
    >
      <span className={clsx('inline-block h-5 w-5 rounded-full bg-white shadow transition', checked ? 'translate-x-5' : 'translate-x-0.5')} />
    </button>
  );
}

/**
 * Every project, not just the listed ones, with a switch for is_show. Closing
 * reports whether anything changed so the Dashboard can refresh its list.
 */
export default function ManageProjectsModal({ open, onClose }) {
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ projects: [], total: 0 });
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState({});
  const [retry, setRetry] = useState(0);
  const changed = useRef(false);

  // Wait for a pause in typing before asking the server.
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(input.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [input]);

  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    setError('');
    fetchManageProjects({ q, show: FILTERS.find((f) => f.key === filter).show, page })
      .then((res) => {
        if (!live) return;
        setData({ projects: res.projects, total: res.total });
        setLoaded(true);
      })
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [open, q, filter, page, retry]);

  const close = () => {
    const didChange = changed.current;
    changed.current = false;
    onClose(didChange);
  };

  const toggle = async (project) => {
    const next = !project.isShow;
    const patch = (isShow) =>
      setData((d) => ({ ...d, projects: d.projects.map((p) => (p.id === project.id ? { ...p, isShow } : p)) }));
    patch(next);
    setSaving((s) => ({ ...s, [project.id]: true }));
    setError('');
    try {
      await setProjectShown(project.id, next);
      changed.current = true;
    } catch (e) {
      patch(project.isShow);
      setError(`Could not update ${project.id}. ${e.message}`);
    } finally {
      setSaving((s) => ({ ...s, [project.id]: false }));
    }
  };

  const pageCount = pageCountOf(data.total);

  return (
    <Modal
      open={open}
      title="Manage projects"
      onClose={close}
      width="max-w-4xl"
      footer={<Button onClick={close}>Done</Button>}
    >
      <p className="mb-4 text-sm text-slate-500">
        The dashboard lists projects that are <strong className="text-slate-700">{DASHBOARD_FILTER.status}</strong> and switched on
        here. Turning a project off hides it from the dashboard; nothing is deleted.
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchInput
          value={input}
          onChange={setInput}
          placeholder="Search code or project name"
          label="Search all projects"
          className="min-w-[14rem] flex-1"
        />
        <div className="flex gap-0.5 rounded-md bg-slate-200/60 p-0.5" role="group" aria-label="Filter by visibility">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => {
                setFilter(f.key);
                setPage(1);
              }}
              className={clsx(
                'rounded px-3 py-1.5 text-xs font-semibold transition',
                filter === f.key ? 'bg-white text-slate-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="mb-3 flex items-center justify-between gap-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-status-red">
          <span>{error}</span>
          <button type="button" onClick={() => setRetry((n) => n + 1)} className="shrink-0 font-semibold hover:underline">
            Reload
          </button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <th className="py-2 pr-3 font-semibold">Code</th>
              <th className="py-2 pr-3 font-semibold">Project</th>
              <th className="py-2 pr-3 font-semibold">Status</th>
              <th className="py-2 pr-3 font-semibold">Belongs to</th>
              <th className="py-2 text-right font-semibold">Show</th>
            </tr>
          </thead>
          <tbody>
            {!loaded && !error && (
              <tr>
                <td colSpan={5} className="py-8 text-center text-slate-500">
                  Loading projects…
                </td>
              </tr>
            )}
            {loaded && data.projects.length === 0 && (
              <tr>
                <td colSpan={5} className="py-8 text-center text-slate-500">
                  {q ? `No projects match “${q}”.` : 'No projects here.'}
                </td>
              </tr>
            )}
            {data.projects.map((p) => (
              <tr key={p.id} className="border-b border-slate-100 align-top">
                <td className="py-3 pr-3 font-semibold text-slate-800">{p.id}</td>
                <td className="py-3 pr-3">
                  <div className="font-medium text-slate-800">{p.name}</div>
                  {p.siteEname && <div className="line-clamp-1 max-w-sm text-xs text-slate-500">{p.siteEname}</div>}
                </td>
                <td className="py-3 pr-3">
                  <Badge tone={p.siteStatus === DASHBOARD_FILTER.status ? 'green' : 'slate'}>{p.siteStatus || '—'}</Badge>
                </td>
                <td className="py-3 pr-3 text-slate-600">{p.belongsTo || '—'}</td>
                <td className="py-3">
                  <div className="flex flex-col items-end gap-1">
                    <Switch
                      checked={p.isShow}
                      busy={!!saving[p.id]}
                      label={`${p.isShow ? 'Hide' : 'Show'} ${p.id} on the dashboard`}
                      onChange={() => toggle(p)}
                    />
                    {p.isShow && p.siteStatus !== DASHBOARD_FILTER.status && (
                      <span className="text-[10px] text-slate-400">Not listed: not {DASHBOARD_FILTER.status}</span>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Pagination page={page} pageCount={pageCount} total={data.total} pageSize={PAGE_SIZE} onPage={setPage} />
    </Modal>
  );
}
