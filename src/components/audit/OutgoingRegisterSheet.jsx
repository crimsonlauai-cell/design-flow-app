import { useEffect, useRef, useState } from 'react';
import { Plus, X, Check, Save, Loader2, FileDown, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { useStore } from '../../store/useStore';
import { can, ACTIONS } from '../../lib/permissions';
import { ROLES } from '../../models/schema';
import { openDocument } from '../../lib/upload';
import {
  REPORT_SHEET,
  normalizeRegister,
  emptyRegister,
  sheetTitle,
  makeDrawingRow,
  makeReportRow,
  removeIssue,
  emptySheet,
  carrySignatures,
} from '../../models/outgoingRegister';
import { Badge, Button } from '../ui';
import FileActions, { ShareLinkButton } from '../FileActions';
import { deleteOrphanedSingles } from '../../lib/drawingSplit';
import { coveringIssue, issueFingerprint } from '../../lib/auditStatus';
import { hasLiveSignature, logEntry, makeSignature, SLOTS, SLOT_LABELS, VOID_WARNING } from '../../lib/signing';
import SignSlot from './SignOff';

// ---------------------------------------------------------------------------
// The Outgoing Register rendered as the controlled workbook's matrix: an issue
// per column (with its Year/Month/Day header), a report/drawing per row, and
// the revision in each cell. Every field stays editable on the light-blue fill,
// and the whole sheet saves behind one Save — the audit-page principles.
// ---------------------------------------------------------------------------

const cellClass = 'w-full bg-sky-50 px-1 py-0.5 text-center text-[11px] outline-none focus:bg-sky-100';
const textClass = 'w-full bg-sky-50 px-1.5 py-0.5 text-[11px] outline-none focus:bg-sky-100';

function HeaderCell({ value, onChange, editable, width = 'w-12' }) {
  return (
    <td className={clsx('border border-slate-400 p-0', width)}>
      <input
        className={cellClass}
        value={value ?? ''}
        disabled={!editable}
        onChange={(e) => onChange(e.target.value)}
      />
    </td>
  );
}

export default function OutgoingRegisterSheet({ project, sheetKey, packageName, packages }) {
  const role = useStore((s) => s.role);
  const getAuditDoc = useStore((s) => s.getAuditDoc);
  const loadAuditDoc = useStore((s) => s.loadAuditDoc);
  const mutateAuditDoc = useStore((s) => s.mutateAuditDoc);
  const packagesDoc = useStore((s) => s.projectPackages[project.id]);
  const setAuditDirty = useStore((s) => s.setAuditDirty);
  const setAuditSaveHandler = useStore((s) => s.setAuditSaveHandler);

  const cached = getAuditDoc(project.id, 'outgoing');
  const [doc, setDoc] = useState(() => normalizeRegister(cached) || emptyRegister());
  const [loaded, setLoaded] = useState(!!cached);
  const [saving, setSaving] = useState(false);
  const [savedTick, setSavedTick] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saveError, setSaveError] = useState('');

  const editable = can(role, ACTIONS.MANAGE);
  const isReport = sheetKey === REPORT_SHEET;

  // Mirrors `doc` so save() always persists the newest edit, never a stale closure.
  const docRef = useRef(doc);
  docRef.current = doc;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  // The register as last read or saved: on Save, any single-drawing file it
  // had that the new version no longer points at is deleted from Nextcloud.
  const savedRef = useRef(cached ? normalizeRegister(cached) : null);

  // Render instantly from cache, but ALWAYS revalidate in the background: an
  // issue added from the Stage 2 modal (or by someone else) would otherwise
  // never reach a tab that had already cached the register. Unsaved edits win —
  // a late response must never overwrite what the user is typing.
  useEffect(() => {
    let alive = true;
    loadAuditDoc(project.id, 'outgoing').then((d) => {
      if (!alive || dirtyRef.current) return;
      setDoc(normalizeRegister(d));
      savedRef.current = normalizeRegister(d);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [project.id, loadAuditDoc]);

  const sheet = doc.sheets?.[sheetKey] || { issues: [], rows: [] };

  const mutate = (fn) => {
    setDoc((cur) => ({
      ...cur,
      sheets: { ...cur.sheets, [sheetKey]: fn(cur.sheets[sheetKey] || sheet) },
    }));
    setDirty(true);
    setAuditDirty(true);
    setAuditSaveHandler(save);
  };

  const confirm = useStore((st) => st.confirm);
  const isAdmin = role === ROLES.ADMIN;
  const setIssue = (id, patch) =>
    mutate((s) => ({ ...s, issues: s.issues.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
  const setRow = (id, patch) =>
    mutate((s) => ({ ...s, rows: s.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
  const setCell = (rowId, issueId, v) =>
    mutate((s) => ({
      ...s,
      rows: s.rows.map((r) => (r.id === rowId ? { ...r, cells: { ...r.cells, [issueId]: v } } : r)),
    }));
  const removeRow = (id) => mutate((s) => ({ ...s, rows: s.rows.filter((r) => r.id !== id) }));

  // Undoing a whole issue, and clearing a sheet, are the two things that were
  // missing: a column generated in error could be edited cell by cell but never
  // withdrawn, and a sheet could not be emptied at all.
  const deleteIssue = async (issue) => {
    const ok = await confirm({
      title: `Delete issue ${issue.no}?`,
      message: `This removes the whole ${issue.no} column${
        issue.date ? ` (${issue.date})` : ''
      } and every revision recorded under it. Drawings left with no revisions are removed too. Nothing is written until you Save.`,
      confirmLabel: 'Delete issue',
    });
    if (ok) mutate((sh) => removeIssue(sh, issue.id));
  };

  const resetSheet = async () => {
    const ok = await confirm({
      title: `Clear the ${sheetTitle(sheetKey)} sheet?`,
      message: `All ${sheet.issues.length} issue(s) and ${sheet.rows.length} row(s) on this sheet are removed. Other sheets are untouched. Nothing is written until you Save.`,
      confirmLabel: 'Clear sheet',
    });
    if (ok) mutate(() => emptySheet());
  };
  const addRow = () =>
    mutate((s) => ({ ...s, rows: [...s.rows, isReport ? makeReportRow({}) : makeDrawingRow({})] }));
  // An issue column links back to the exact file it was generated from: a PDF
  // opens in a new tab, anything else falls back to a download.
  const openIssueFile = (issue) => openDocument(issue.fileUrl, issue.fileName);

  const save = async () => {
    setSaving(true);
    setSaveError('');
    try {
      const before = savedRef.current;
      const voided = Object.entries(before?.sheets || {}).some(([key, s]) =>
        (s.issues || []).some((i) => {
          const fp = issueFingerprint(before, key, i);
          if (!hasLiveSignature(i.signatures, fp)) return false;
          const now = docRef.current.sheets?.[key]?.issues?.find((x) => x.id === i.id);
          return !now || issueFingerprint(docRef.current, key, now) !== fp;
        })
      );
      if (voided) {
        const ok = await confirm({ title: 'Save and void the signatures?', message: VOID_WARNING, confirmLabel: 'Save and void' });
        if (!ok) return false;
      }
      const stored = await mutateAuditDoc(project.id, 'outgoing', (raw) => carrySignatures(docRef.current, raw));
      docRef.current = normalizeRegister(stored);
      setDoc(docRef.current);
      // Only after the register is safely written: a removed issue, row or
      // cleared sheet takes its single-drawing PDFs (and their links) with it.
      if (savedRef.current) await deleteOrphanedSingles(savedRef.current, docRef.current);
      savedRef.current = docRef.current;
      setDirty(false);
      setAuditDirty(false);
      setSavedTick(true);
      setTimeout(() => setSavedTick(false), 2500);
      return true;
    } catch (e) {
      setSaveError(`Not saved. Try again. · 未能儲存，請再試一次。(${e?.message || e})`);
      return false;
    } finally {
      setSaving(false);
    }
  };

  /** Sign or withdraw one slot of one issue, on top of the stored register. */
  const signIssue = (issueId) => async (slot, sign, expected) => {
    const { currentUser } = useStore.getState();
    const find = (reg) => reg.sheets?.[sheetKey]?.issues?.find((i) => i.id === issueId);
    const seen = issueFingerprint(docRef.current, sheetKey, find(docRef.current));
    const next = await mutateAuditDoc(project.id, 'outgoing', (raw) => {
      const cur = normalizeRegister(raw);
      const issue = find(cur);
      const fp = issueFingerprint(cur, sheetKey, issue);
      if (!issue || (sign && fp !== seen)) {
        throw new Error('The register was changed by someone else. Reload and check it before signing. · 登記表已被他人修改，請重新載入並核對後再簽。');
      }
      const signatures = { ...(issue.signatures || {}) };
      const old = signatures[slot];
      delete signatures[slot];
      if (sign) signatures[slot] = makeSignature({ by: currentUser, role, expected, fp });
      const target = cur.sheets[sheetKey];
      return {
        ...cur,
        sheets: {
          ...cur.sheets,
          [sheetKey]: { ...target, issues: target.issues.map((i) => (i.id === issueId ? { ...i, signatures } : i)) },
        },
        signatureLog: [
          ...(cur.signatureLog || []),
          logEntry({ action: sign ? 'sign' : 'withdraw', target: `${sheetKey}/${issue.no}`, slot, by: currentUser, role, signature: signatures[slot] || old }),
        ],
      };
    });
    const reg = normalizeRegister(next);
    savedRef.current = reg;
    setDoc(reg);
  };

  if (!loaded) return <p className="text-sm text-slate-500">Loading register…</p>;

  // Issues that came from a submission are the ones to sign. A column typed by
  // hand belongs to no submission, so no audit waits for it.
  const linkedIssues = sheet.issues.filter((i) => i.source?.submissionId);
  const submissionTitle = ({ packageId, submissionId }) => {
    const pkg = packagesDoc?.packages?.find((p) => p.id === packageId);
    const sub = packagesDoc?.submissions?.[packageId]?.find((s) => s.id === submissionId);
    return `${pkg?.name || packageId} · ${sub?.name || submissionId}`;
  };

  const pkgName = packageName || packages?.find((p) => p.type === sheetKey)?.name || sheetKey;

  return (
    <div className="glass-panel overflow-hidden p-0">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-white/60 px-5 py-3">
        <div>
          <h3 className="text-sm font-bold text-slate-800">{sheetTitle(sheetKey, pkgName)}</h3>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {sheet.issues.length} issue(s) · {sheet.rows.length} row(s)
          </p>
        </div>
        {editable && (
          <div className="flex items-center gap-3">
            {saveError && <span className="text-xs text-status-red">{saveError}</span>}
            {savedTick && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-status-green">
                <Check className="h-4 w-4" /> Saved
              </span>
            )}
            {/* Emptying a controlled register is an Admin decision, not an
                everyday one — a mis-generated single issue has its own X. */}
            {isAdmin && (sheet.issues.length > 0 || sheet.rows.length > 0) && (
              <Button size="sm" variant="secondary" icon={Trash2} onClick={resetSheet}>
                Clear sheet
              </Button>
            )}
            <Button size="sm" icon={saving ? Loader2 : Save} disabled={saving} onClick={save}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </div>
        )}
      </div>

      <div className="overflow-x-auto p-4">
        <table className="register-table border-collapse text-[11px]">
          {/* A real thead so the header block repeats on page 2 when the
              register runs long (a package can carry 28+ drawing rows). */}
          <thead>
            <tr>
              <td className="border border-slate-400 px-2 py-1 font-semibold">Project No :</td>
              <td className="border border-slate-400 px-2 py-1" colSpan={2}>
                {project.id}
              </td>
              <td className="border border-slate-400 px-2 py-1 font-semibold">Issue No.</td>
              {sheet.issues.map((i) => (
                <td key={i.id} className="border border-slate-400 px-1 py-1 text-center font-semibold">
                  <span className="inline-flex items-center gap-1">
                    {i.fileUrl ? (
                      <button
                        onClick={() => openIssueFile(i)}
                        title={`Open ${i.fileName || 'the issued drawings'}`}
                        className="inline-flex items-center gap-0.5 text-brand underline decoration-dotted underline-offset-2 transition hover:text-brand-dark"
                      >
                        {i.no}
                        <FileDown className="h-3 w-3" />
                      </button>
                    ) : (
                      i.no
                    )}
                    <ShareLinkButton fileUrl={i.fileUrl} small />
                    {editable && (
                      <button
                        onClick={() => deleteIssue(i)}
                        title={`Delete issue ${i.no}`}
                        aria-label={`Delete issue ${i.no}`}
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
              <td className="max-w-md border border-slate-400 px-2 py-1 align-top" colSpan={2} rowSpan={3}>
                {project.formalName || project.description || '—'}
              </td>
              <td className="border border-slate-400 px-2 py-1 font-semibold">Year</td>
              {sheet.issues.map((i) => (
                <HeaderCell
                  key={i.id}
                  value={i.year}
                  editable={editable}
                  onChange={(v) => setIssue(i.id, { year: v })}
                />
              ))}
              <td />
            </tr>
            <tr>
              <td className="border border-slate-400 px-2 py-1 font-semibold">Month</td>
              {sheet.issues.map((i) => (
                <HeaderCell
                  key={i.id}
                  value={i.month}
                  editable={editable}
                  onChange={(v) => setIssue(i.id, { month: v })}
                />
              ))}
              <td />
            </tr>
            <tr>
              <td className="border border-slate-400 px-2 py-1 font-semibold">Day</td>
              {sheet.issues.map((i) => (
                <HeaderCell
                  key={i.id}
                  value={i.day}
                  editable={editable}
                  onChange={(v) => setIssue(i.id, { day: v })}
                />
              ))}
              <td />
            </tr>

            <tr>
              <td className="border border-slate-400 px-2 py-1 font-semibold">
                {isReport ? 'Reference No.' : 'Drawing No.'}
              </td>
              <td className="border border-slate-400 px-2 py-1 font-semibold" colSpan={2}>
                {isReport ? 'Report Title' : 'Drawing Title'}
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
            {sheet.rows.length === 0 ? (
              <tr>
                <td className="px-2 py-6 text-center text-slate-500" colSpan={5 + sheet.issues.length}>
                  Nothing issued yet. Completing Stage 2 on a submission adds an issue here.
                </td>
              </tr>
            ) : (
              sheet.rows.map((r) => (
                <tr key={r.id}>
                  <td className="w-32 border border-slate-400 p-0">
                    <input
                      className={textClass}
                      value={isReport ? r.refNo || '' : r.drawingNo || ''}
                      disabled={!editable}
                      onChange={(e) => setRow(r.id, isReport ? { refNo: e.target.value } : { drawingNo: e.target.value })}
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
                    // This drawing's own PDF in this issue, when one was cut.
                    const single = r.files?.[i.id];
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
                      <button onClick={() => removeRow(r.id)} className="text-slate-300 hover:text-status-red">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        {editable && (
          <button
            onClick={addRow}
            className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-brand hover:underline"
          >
            <Plus className="h-3 w-3" /> Add row
          </button>
        )}

        {linkedIssues.length > 0 && (
          <table className="mt-6 w-full min-w-[44rem] border-collapse text-[11px]">
            <thead>
              <tr>
                <th className="w-44 border border-slate-400 px-2 py-1 text-left font-semibold">Sign-off per issue</th>
                {SLOTS.map((s) => (
                  <th key={s} className="border border-slate-400 px-2 py-1 text-left font-semibold">
                    {SLOT_LABELS[s]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {linkedIssues.map((i) => {
                const cover = isReport ? coveringIssue(doc, i) : null;
                return (
                  <tr key={i.id} className="align-top">
                    <td className="border border-slate-400 px-2 py-1.5">
                      <strong>{i.no}</strong>
                      <br />
                      {submissionTitle(i.source)}
                    </td>
                    {cover ? (
                      <td className="border border-slate-400 px-2 py-1.5 text-slate-500" colSpan={3}>
                        Signed together with drawing issue {cover.no}, on its own sheet. · 與圖則 {cover.no} 一併簽署。
                      </td>
                    ) : (
                      SLOTS.map((s) => (
                        <td key={s} className="border border-slate-400 px-2 py-1.5">
                          <SignSlot
                            project={project}
                            slot={s}
                            signatures={i.signatures}
                            fp={issueFingerprint(doc, sheetKey, i)}
                            blocked={dirty ? 'Save your changes first. · 請先儲存改動。' : ''}
                            onSign={signIssue(i.id)}
                          />
                        </td>
                      ))
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {!editable && <p className="mt-4 text-[11px] text-slate-500">Read-only for your role.</p>}
        <p className="no-print mt-3 text-[11px] leading-relaxed text-slate-500">
          <Badge tone="blue">Tip</Badge> Cells on the light-blue fill are editable. A blank cell means that row was
          not part of that issue; a dash “-” means it went out with no revision letter on the sheet. Click an Issue
          No. to open the whole drawing set it was generated from; the eye beside a revision opens that one
          drawing, and the link icon copies a share link to it.
        </p>
      </div>
    </div>
  );
}
