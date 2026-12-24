import { useEffect, useRef, useState } from 'react';
import { Stamp, Plus, X, Check, Save, Loader2, FileDown, Mail, ChevronDown, ChevronUp, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { useStore } from '../store/useStore';
import { can, ACTIONS } from '../lib/permissions';
import { ROLES } from '../models/schema';
import { openDocument } from '../lib/upload';
import {
  normalizeRecord,
  emptyRecord,
  sheetTitle,
  LETTER_ROWS,
  removeIssue,
  emptySheet,
} from '../models/approvalRegister';
import { makeDrawingRow } from '../models/outgoingRegister';
import { Badge, Button, EmptyState, GlassCard } from './ui';
import FileActions, { ShareLinkButton } from './FileActions';
import { deleteOrphanedSingles } from '../lib/drawingSplit';

// ---------------------------------------------------------------------------
// The Approval Register, rendered as the same matrix as the Outgoing Register: a
// decision per column, a drawing per row, the approved revision in each cell.
// The two fixed letter rows sit above the drawings and carry the link to the
// actual letter, so the record opens the document rather than just naming it.
//
// Lives on the project page — this is an operational record of what the
// authority approved, not part of the ISO 9001 controlled document set.
// ---------------------------------------------------------------------------

const cellClass = 'w-full bg-sky-50 px-1 py-0.5 text-center text-[11px] outline-none focus:bg-sky-100';
const textClass = 'w-full bg-sky-50 px-1.5 py-0.5 text-[11px] outline-none focus:bg-sky-100';

/** Opens a stored file: a PDF in a new tab, anything else as a download. */
const openFile = (fileUrl, fileName) => openDocument(fileUrl, fileName);

function FileLink({ label, fileUrl, fileName, title }) {
  if (!fileUrl) return <span className="text-slate-500">{label}</span>;
  return (
    <button
      onClick={() => openFile(fileUrl, fileName)}
      title={title || `Open ${fileName}`}
      className="inline-flex items-center gap-0.5 font-semibold text-brand underline decoration-dotted underline-offset-2 transition hover:text-brand-dark"
    >
      {label}
      <FileDown className="h-3 w-3" />
    </button>
  );
}

/** A file link plus its 🔗 copy-share button (Design Team only). */
function FileLinkShare(props) {
  return (
    <span className="inline-flex items-center gap-0.5">
      <FileLink {...props} />
      <ShareLinkButton fileUrl={props.fileUrl} small />
    </span>
  );
}

export default function ApprovalRegisterPanel({ project, packages = [] }) {
  const role = useStore((s) => s.role);
  const getProjectDoc = useStore((s) => s.getProjectDoc);
  const loadProjectDoc = useStore((s) => s.loadProjectDoc);
  const saveProjectDoc = useStore((s) => s.saveProjectDoc);

  const cached = getProjectDoc(project.id, 'approvals');
  const [doc, setDoc] = useState(() => normalizeRecord(cached) || emptyRecord());
  const [loaded, setLoaded] = useState(!!cached);
  const [active, setActive] = useState(null);
  const [saving, setSaving] = useState(false);
  const [savedTick, setSavedTick] = useState(false);
  const [dirty, setDirty] = useState(false);
  // Collapsed by default: this sits above the submission packages as the entry
  // point, so it must not push the packages off the screen.
  const [open, setOpen] = useState(false);

  const editable = can(role, ACTIONS.MANAGE);
  const isAdmin = role === ROLES.ADMIN;
  const confirm = useStore((st) => st.confirm);

  const docRef = useRef(doc);
  docRef.current = doc;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  // As last read or saved — on Save, single-drawing files no longer referenced are deleted.
  const savedRef = useRef(cached ? normalizeRecord(cached) : null);

  // Render from cache, but always revalidate — a decision recorded from Stage 3
  // must reach a page that had already cached the record. Unsaved edits win.
  useEffect(() => {
    let alive = true;
    loadProjectDoc(project.id, 'approvals').then((d) => {
      if (!alive || dirtyRef.current) return;
      setDoc(normalizeRecord(d));
      savedRef.current = normalizeRecord(d);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [project.id, loadProjectDoc]);

  // Default to the first package that actually holds a decision.
  useEffect(() => {
    if (active || !packages.length) return;
    const withData = packages.find((p) => (doc.sheets?.[p.type]?.issues || []).length > 0);
    setActive((withData || packages[0]).type);
  }, [active, packages, doc]);

  const sheetKey = active;
  const sheet = (sheetKey && doc.sheets?.[sheetKey]) || { issues: [], letters: {}, rows: [] };
  const pkgName = packages.find((p) => p.type === sheetKey)?.name || sheetKey;

  const mutate = (fn) => {
    setDoc((cur) => ({ ...cur, sheets: { ...cur.sheets, [sheetKey]: fn(cur.sheets[sheetKey] || sheet) } }));
    setDirty(true);
  };
  const setIssue = (id, patch) =>
    mutate((s) => ({ ...s, issues: s.issues.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
  const setRow = (id, patch) =>
    mutate((s) => ({ ...s, rows: s.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
  const setCell = (rowId, issueId, v) =>
    mutate((s) => ({
      ...s,
      rows: s.rows.map((r) => (r.id === rowId ? { ...r, cells: { ...r.cells, [issueId]: v } } : r)),
    }));
  const setLetter = (key, issueId, v) =>
    mutate((s) => ({
      ...s,
      letters: { ...s.letters, [key]: { ...s.letters?.[key], [issueId]: { ...s.letters?.[key]?.[issueId], mark: v } } },
    }));

  // A decision generated in error could be edited cell by cell but never
  // withdrawn, and a sheet could not be emptied at all. Both now possible —
  // still behind the save gate, so nothing is written until Save.
  const deleteDecision = async (issue) => {
    const ok = await confirm({
      title: `Delete decision ${issue.no}?`,
      message: `This removes the whole ${issue.no} column${
        issue.date ? ` (${issue.date})` : ''
      }, its letter marks and every revision recorded under it. Drawings left with no revisions are removed too. Nothing is written until you Save.`,
      confirmLabel: 'Delete decision',
    });
    if (ok) mutate((sh) => removeIssue(sh, issue.id));
  };

  const resetSheet = async () => {
    const ok = await confirm({
      title: `Clear the ${pkgName} register?`,
      message: `All ${sheet.issues.length} decision(s) and ${sheet.rows.length} drawing row(s) for this package are removed. Other packages are untouched. Nothing is written until you Save.`,
      confirmLabel: 'Clear register',
    });
    if (ok) mutate(() => emptySheet());
  };

  const save = async () => {
    setSaving(true);
    try {
      await saveProjectDoc(project.id, 'approvals', docRef.current);
      if (savedRef.current) await deleteOrphanedSingles(savedRef.current, docRef.current);
      savedRef.current = docRef.current;
      setDirty(false);
      setSavedTick(true);
      setTimeout(() => setSavedTick(false), 2500);
    } catch (e) {
      window.alert(`Not saved · 未能儲存\n${e?.message || e}`);
    } finally {
      setSaving(false);
    }
  };

  const totalDecisions = packages.reduce((n, p) => n + (doc.sheets?.[p.type]?.issues || []).length, 0);
  const withDecisions = packages.filter((p) => (doc.sheets?.[p.type]?.issues || []).length > 0);

  return (
    <GlassCard
      title="Approval Register"
      help="approvalRegisterPanel"
      subtitle="The authority's decisions for this package — approved drawings and their revisions, with each decision letter. Generated when a submission is concluded at Stage 3."
      icon={Stamp}
      actions={
        <div className="flex items-center gap-3">
          {savedTick && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-status-green">
              <Check className="h-4 w-4" /> Saved
            </span>
          )}
          {open && isAdmin && sheet.issues.length > 0 && (
            <Button size="sm" variant="secondary" icon={Trash2} onClick={resetSheet}>
              Clear register
            </Button>
          )}
          {open && editable && totalDecisions > 0 && (
            <Button size="sm" icon={saving ? Loader2 : Save} disabled={saving || !dirty} onClick={save}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            icon={open ? ChevronUp : ChevronDown}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? 'Hide' : 'Open Register'}
          </Button>
        </div>
      }
    >
      {/* Collapsed: a one-line summary so the entry says what is inside. */}
      {!open && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          {!loaded ? (
            'Loading…'
          ) : totalDecisions === 0 ? (
            <>
              <Badge tone="slate">No decision yet</Badge>
              <span>Completing a package at Stage 3 with an Approval or Disapproval adds it here.</span>
            </>
          ) : (
            <>
              <Badge tone="green">
                {totalDecisions} decision{totalDecisions === 1 ? '' : 's'}
              </Badge>
              {withDecisions.map((p) => (
                <Badge key={p.id} tone="blue">
                  {p.name} · {(doc.sheets?.[p.type]?.issues || []).length}
                </Badge>
              ))}
              <span>Approved / disapproved drawings, with the decision letters linked.</span>
            </>
          )}
        </div>
      )}

      {open &&
        (!loaded ? (
          <p className="text-sm text-slate-500">Loading approval record…</p>
        ) : totalDecisions === 0 ? (
          <EmptyState
            icon={Stamp}
            title="No authority decision recorded yet."
            hint="Completing a package at Stage 3 with an Approval or Disapproval adds it here."
          />
        ) : (
          <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            {packages.map((p) => {
              const n = (doc.sheets?.[p.type]?.issues || []).length;
              return (
                <button
                  key={p.id}
                  onClick={() => setActive(p.type)}
                  className={clsx(
                    'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                    sheetKey === p.type ? 'bg-brand text-white' : 'bg-white/70 text-slate-600 hover:bg-white'
                  )}
                >
                  {p.name}
                  <span className={clsx('tabular-nums', sheetKey === p.type ? 'text-blue-100' : 'text-slate-500')}>
                    {n}
                  </span>
                </button>
              );
            })}
          </div>

          <p className="mb-2 text-xs font-bold text-slate-700">{sheetTitle(pkgName)}</p>

          {sheet.issues.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 bg-white/40 px-4 py-6 text-center text-xs text-slate-500">
              No decision recorded for {pkgName} yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="register-table border-collapse text-[11px]">
                {/* Header block in a real thead so it repeats on page 2 when
                    a package accumulates many approved drawings. */}
                <thead>
                  <tr>
                    <td className="border border-slate-400 px-2 py-1 font-semibold">Project No :</td>
                    <td className="border border-slate-400 px-2 py-1" colSpan={2}>
                      {project.id}
                    </td>
                    <td className="border border-slate-400 px-2 py-1 font-semibold">Decision No.</td>
                    {sheet.issues.map((i) => (
                      <td key={i.id} className="whitespace-nowrap border border-slate-400 px-1 py-1 text-center font-semibold">
                        <span className="inline-flex items-center gap-1">
                          <FileLinkShare
                            label={i.no}
                            fileUrl={i.fileUrl}
                            fileName={i.fileName}
                            title={i.fileName ? `Open ${i.fileName}` : undefined}
                          />
                          {editable && (
                            <button
                              onClick={() => deleteDecision(i)}
                              title={`Delete decision ${i.no}`}
                              aria-label={`Delete decision ${i.no}`}
                              className="no-print rounded p-0.5 text-slate-300 transition hover:text-status-red"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </span>
                      </td>
                    ))}
                    <td className="w-6" />
                  </tr>
                  <tr>
                    <td className="border border-slate-400 px-2 py-1 align-top font-semibold" rowSpan={3}>
                      Project Name :
                    </td>
                    <td
                      className="max-w-md border border-slate-400 px-2 py-1 align-top"
                      colSpan={2}
                      rowSpan={3}
                    >
                      {project.formalName || project.description || '—'}
                    </td>
                    <td className="border border-slate-400 px-2 py-1 font-semibold">Year</td>
                    {sheet.issues.map((i) => (
                      <td key={i.id} className="w-12 border border-slate-400 p-0">
                        <input
                          className={cellClass}
                          value={i.year ?? ''}
                          disabled={!editable}
                          onChange={(e) => setIssue(i.id, { year: e.target.value })}
                        />
                      </td>
                    ))}
                    <td />
                  </tr>
                  <tr>
                    <td className="border border-slate-400 px-2 py-1 font-semibold">Month</td>
                    {sheet.issues.map((i) => (
                      <td key={i.id} className="border border-slate-400 p-0">
                        <input
                          className={cellClass}
                          value={i.month ?? ''}
                          disabled={!editable}
                          onChange={(e) => setIssue(i.id, { month: e.target.value })}
                        />
                      </td>
                    ))}
                    <td />
                  </tr>
                  <tr>
                    <td className="border border-slate-400 px-2 py-1 font-semibold">Day</td>
                    {sheet.issues.map((i) => (
                      <td key={i.id} className="border border-slate-400 p-0">
                        <input
                          className={cellClass}
                          value={i.day ?? ''}
                          disabled={!editable}
                          onChange={(e) => setIssue(i.id, { day: e.target.value })}
                        />
                      </td>
                    ))}
                    <td />
                  </tr>

                  {/* The two fixed letter rows, above the drawings and never removable. */}
                  {LETTER_ROWS.map((lr) => (
                    <tr key={lr.key}>
                      <td className="border border-slate-400 px-2 py-1 font-semibold" colSpan={4}>
                        <span className="inline-flex items-center gap-1.5">
                          <Mail className="h-3 w-3 text-brand" />
                          {lr.label}
                        </span>
                      </td>
                      {sheet.issues.map((i) => {
                        const cell = sheet.letters?.[lr.key]?.[i.id];
                        return (
                          <td key={i.id} className="border border-slate-400 p-0 text-center">
                            {cell?.fileUrl ? (
                              <FileLinkShare label={cell.mark || '✓'} fileUrl={cell.fileUrl} fileName={cell.fileName} />
                            ) : (
                              <input
                                className={cellClass}
                                value={cell?.mark || ''}
                                disabled={!editable}
                                onChange={(e) => setLetter(lr.key, i.id, e.target.value)}
                              />
                            )}
                          </td>
                        );
                      })}
                      <td />
                    </tr>
                  ))}

                  <tr>
                    <td className="border border-slate-400 px-2 py-1 font-semibold">Drawing No.</td>
                    <td className="border border-slate-400 px-2 py-1 font-semibold" colSpan={2}>
                      Drawing Title
                    </td>
                    <td
                      className="border border-slate-400 px-2 py-1 text-center font-semibold"
                      colSpan={sheet.issues.length + 1}
                    >
                      Revisions
                    </td>
                    <td />
                  </tr>
                </thead>

                <tbody>
                  {sheet.rows.map((r) => (
                    <tr key={r.id}>
                      <td className="w-32 border border-slate-400 p-0">
                        <input
                          className={textClass}
                          value={r.drawingNo || ''}
                          disabled={!editable}
                          onChange={(e) => setRow(r.id, { drawingNo: e.target.value })}
                        />
                      </td>
                      <td className="min-w-[18rem] border border-slate-400 p-0" colSpan={3}>
                        <input
                          className={textClass}
                          value={r.title || ''}
                          disabled={!editable}
                          onChange={(e) => setRow(r.id, { title: e.target.value })}
                        />
                      </td>
                      {sheet.issues.map((i) => {
                        const single = r.files?.[i.id]; // this drawing's own approved PDF
                        return (
                          <td key={i.id} className="w-12 border border-slate-400 p-0">
                            <div className="flex items-center">
                              <input
                                className={cellClass}
                                value={r.cells?.[i.id] || ''}
                                disabled={!editable}
                                onChange={(e) => setCell(r.id, i.id, e.target.value)}
                              />
                              {single?.fileUrl && (
                                <span className="no-print flex shrink-0 items-center pr-0.5">
                                  <FileActions fileUrl={single.fileUrl} fileName={single.fileName} small />
                                </span>
                              )}
                            </div>
                          </td>
                        );
                      })}
                      <td className="w-6 text-center">
                        {editable && (
                          <button
                            onClick={() => mutate((s) => ({ ...s, rows: s.rows.filter((x) => x.id !== r.id) }))}
                            className="text-slate-300 hover:text-status-red"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {editable && (
                <button
                  onClick={() => mutate((s) => ({ ...s, rows: [...s.rows, makeDrawingRow({})] }))}
                  className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-brand hover:underline"
                >
                  <Plus className="h-3 w-3" /> Add row
                </button>
              )}
            </div>
          )}

            <p className="no-print mt-3 text-[11px] leading-relaxed text-slate-500">
              <Badge tone="blue">Tip</Badge> Cells on the light-blue fill are editable. Click a Decision No. to open
              the approved drawings, or a letter's tick to open the letter itself.
            </p>
          </>
        ))}
    </GlassCard>
  );
}
