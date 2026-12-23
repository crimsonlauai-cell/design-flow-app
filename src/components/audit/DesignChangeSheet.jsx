import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Save,
  Loader2,
  Plus,
  X,
  FileDown,
  Sparkles,
  Wand2,
  AlertTriangle,
  Trash2,
} from 'lucide-react';
import clsx from 'clsx';
import { useStore, submissionKeyOf } from '../../store/useStore';
import { can, ACTIONS } from '../../lib/permissions';
import { ROLES } from '../../models/schema';
import { openDocument } from '../../lib/upload';
import { REPORT_SHEET, normalizeRegister } from '../../models/outgoingRegister';
import {
  DESIGN_CHANGE_SECTIONS,
  VERIFICATION_ITEMS,
  normalizeDesignChanges,
  buildSheet,
  putSheet,
  getSheet,
  makeChangeRow,
  issueForSubmission,
  incomingOf,
  mergeMaterialRows,
  dropSheet,
} from '../../models/designChange';
import { signatoriesFor, SIGNATORY_TITLES, backfillSignatories } from '../../lib/signatories';
import { getStorage, base64ToBytes } from '../../services/storage';
import { readMaterial, canRead } from '../../lib/materialRead';
import { summariseMaterial, modelAvailable } from '../../lib/summarise';
import { Badge, Button, EmptyState } from '../ui';
import PrintableSheet from './PrintableSheet';
import HelpTip from '../HelpTip';
import { ShareLinkButton } from '../FileActions';
import { confirmMaterialsRead } from '../../lib/aiConfirm';

// ---------------------------------------------------------------------------
// Design Quality Plan — Design Change page, one per submission. Says WHY the
// submission happened, pulling its reasons from the Stage 1 incoming materials
// and its issue numbers from the Outgoing Register, each as a live link.
// ---------------------------------------------------------------------------

const cellInput =
  'w-full bg-sky-50 px-1.5 py-1 text-[12px] outline-none focus:bg-sky-100 disabled:opacity-60';

const openFile = (fileUrl, fileName) => openDocument(fileUrl, fileName);

function FileLink({ label, fileUrl, fileName }) {
  if (!fileUrl) return <span className="text-slate-500">{label}</span>;
  return (
    <button
      onClick={() => openFile(fileUrl, fileName)}
      title={`Open ${fileName}`}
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

export default function DesignChangeSheet({ project, pkg, submission, pageNo, pageTotal }) {
  const role = useStore((s) => s.role);
  const getAuditDoc = useStore((s) => s.getAuditDoc);
  const loadAuditDoc = useStore((s) => s.loadAuditDoc);
  const saveAuditDoc = useStore((s) => s.saveAuditDoc);
  const loadSubmission = useStore((s) => s.loadSubmission);
  const submissionStates = useStore((s) => s.submissions);
  const setAuditDirty = useStore((s) => s.setAuditDirty);
  const setAuditSaveHandler = useStore((s) => s.setAuditSaveHandler);

  const pkgType = pkg.type;
  const section = DESIGN_CHANGE_SECTIONS[pkgType];
  const items = VERIFICATION_ITEMS[pkgType] || [];

  const cached = getAuditDoc(project.id, 'designchange');
  const [doc, setDoc] = useState(() => normalizeDesignChanges(cached));
  const [loaded, setLoaded] = useState(!!cached);
  const [register, setRegister] = useState(null);
  const active = submission?.id || null;
  const [sheet, setSheet] = useState(null);
  const [saving, setSaving] = useState(false);
  const [savedTick, setSavedTick] = useState(false);
  const [dirty, setDirty] = useState(false);
  // Reading the incoming materials is on demand — it opens real files and calls
  // the AI model, so it never runs just because the page was opened.
  const [reading, setReading] = useState(false);
  const [readProgress, setReadProgress] = useState('');
  const [readReport, setReadReport] = useState(null); // [{ fileName, summary, skipped }]

  const editable = can(role, ACTIONS.MANAGE);
  const isAdmin = role === ROLES.ADMIN;
  const confirm = useStore((st) => st.confirm);

  const docRef = useRef(doc);
  docRef.current = doc;
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  useEffect(() => {
    let alive = true;
    loadAuditDoc(project.id, 'designchange').then((d) => {
      if (!alive || dirtyRef.current) return;
      setDoc(normalizeDesignChanges(d));
      setLoaded(true);
    });
    // The register supplies the issue numbers and their file links.
    loadAuditDoc(project.id, 'outgoing').then((d) => alive && setRegister(normalizeRegister(d)));
    return () => {
      alive = false;
    };
  }, [project.id, loadAuditDoc]);

  // The change rows seed from Stage 1 incoming materials, so that stream must
  // be loaded before a new sheet is built.
  const stateKey = active ? submissionKeyOf(project.id, pkg.id, active) : null;
  const subState = stateKey ? submissionStates[stateKey] : null;
  useEffect(() => {
    if (active) loadSubmission(project.id, pkg.id, active);
  }, [project.id, pkg.id, active, loadSubmission]);

  // Rebuild only when the target actually changes. A rebuild while the user has
  // unsaved work — freshly read AI summaries, most expensively — would throw it
  // away, so anything dirty is left alone until it is saved or the tab changes.
  const builtFor = useRef(null);
  useEffect(() => {
    if (!loaded || !active || !subState || !submission) return;
    const sub = submission;
    const target = `${pkgType}/${active}`;
    if (builtFor.current === target && dirtyRef.current) return;
    builtFor.current = target;
    const names = signatoriesFor(project);
    const built = buildSheet(doc, {
      pkgType,
      submissionId: sub.id,
      submissionName: sub.name,
      // The actual date issued to the authority, or blank. No falling back to a
      // target — an audit sheet states what happened.
      date: subState.completion?.[2] || '',
      signatories: names,
    });
    // Sheets saved before the names were derived still hold blanks; fill them.
    const { block, changed } = backfillSignatories(built.signoff || {}, names, 'reviewedBy');
    setSheet(changed ? { ...built, signoff: block } : built);
    // Deliberately NOT marked dirty: the backfill only fills blanks, and
    // flagging it would prompt "unsaved changes" merely for opening a page.
    // The names render every time regardless, and persist on the next save.
    setDirty(false);
  }, [loaded, active, doc, subState, pkgType, submission, project]);

  // A sheet seeded from the wrong submission's materials had no way back —
  // the rows had to be deleted one by one and the description retyped.
  const resetSheet = async () => {
    const ok = await confirm({
      title: 'Reset this Design Change sheet?',
      message:
        'The description, rows and references on this submission’s sheet are cleared, and it rebuilds from the Stage 1 incoming materials. Other submissions are untouched. This is written immediately.',
      confirmLabel: 'Reset sheet',
    });
    if (!ok) return;
    setSaving(true);
    try {
      const next = dropSheet(docRef.current, pkgType, active);
      await saveAuditDoc(project.id, 'designchange', next);
      setDoc(normalizeDesignChanges(next));
      setDirty(false);
      setAuditDirty(false);
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const next = putSheet(docRef.current, pkgType, active, sheetRef.current);
      await saveAuditDoc(project.id, 'designchange', next);
      setDoc(normalizeDesignChanges(next));
      setDirty(false);
      setAuditDirty(false);
      setSavedTick(true);
      setTimeout(() => setSavedTick(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const touch = () => {
    setDirty(true);
    setAuditDirty(true);
    setAuditSaveHandler(() => save);
  };

  /**
   * Open each incoming design material, read what it actually says, and let the
   * AI model turn it into the one-line "why" this page needs. Formats that
   * cannot be read usefully are reported as skipped rather than guessed at.
   */
  const readMaterials = async () => {
    const records = incomingOf((subState?.records || []).filter((r) => !r.flaggedForCleanup));
    if (!records.length) {
      setReadReport({ empty: true, items: [] });
      return;
    }
    // Rows that came from these materials before are rewritten by a new read.
    const autoRows = (sheet?.rows || []).filter((r) => r.incomingId).length;
    if (!(await confirmMaterialsRead({ count: records.length, autoRows }))) return;
    setReading(true);
    setReadReport(null);
    try {
      const haveModel = await modelAvailable();
      const items = [];
      for (let i = 0; i < records.length; i += 1) {
        const rec = records[i];
        setReadProgress(`Reading ${i + 1} of ${records.length} — ${rec.fileName}`);
        const gate = canRead(rec.fileName);
        if (!gate.ok) {
          items.push({ record: rec, fileName: rec.fileName, skipped: gate.reason, summary: rec.remark || '' });
          continue;
        }
        try {
          const { base64 } = await getStorage().fetchDocument(rec.fileUrl);
          const { text } = await readMaterial(rec.fileName, base64ToBytes(base64));
          let summary = rec.remark || '';
          if (haveModel) {
            setReadProgress(`Summarising ${i + 1} of ${records.length} — ${rec.fileName}`);
            summary = (await summariseMaterial({
              text,
              fileName: rec.fileName,
              provider: rec.provider,
              channel: rec.channel,
              receivedDate: rec.receivedDate,
              remark: rec.remark,
            })) || rec.remark || '';
          }
          items.push({
            record: rec,
            fileName: rec.fileName,
            summary,
            skipped: haveModel ? null : 'AI model not reachable — text was read but not summarised',
          });
        } catch (e) {
          items.push({ record: rec, fileName: rec.fileName, skipped: e.message, summary: rec.remark || '' });
        }
      }

      // Idempotent: reading again restates these rows instead of adding copies.
      patch((s) => ({ ...s, rows: mergeMaterialRows(s.rows, items) }));
      setReadReport({ items, model: haveModel });
    } finally {
      setReading(false);
      setReadProgress('');
    }
  };
  const patch = (fn) => {
    setSheet((s) => fn(s));
    touch();
  };
  const setRow = (id, p) => patch((s) => ({ ...s, rows: s.rows.map((r) => (r.id === id ? { ...r, ...p } : r)) }));

  if (!section) return null;
  if (!submission) {
    return (
      <div className="glass-panel p-6">
        <EmptyState
          icon={Sparkles}
          title={`No submission in ${pkg.name} yet.`}
          hint="A Design Change page is written per submission."
        />
      </div>
    );
  }
  if (!loaded || !sheet) return <p className="text-sm text-slate-500">Loading design change page…</p>;

  const dis = !editable;
  const dwgIssue = issueForSubmission(register?.sheets?.[pkgType], pkg.id, active);
  const calIssue = issueForSubmission(register?.sheets?.[REPORT_SHEET], pkg.id, active);
  const savedAlready = !!getSheet(doc, pkgType, active)?.savedAt;

  return (
    <div className="glass-panel overflow-hidden p-0">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-white/60 px-5 py-3">
        <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-800">
          Section {section.letter} · {pkg.name} — {submission?.name}
          {savedAlready && <Badge tone="green">Saved</Badge>}
        </div>
        <div className="flex items-center gap-3">
          {savedTick && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-status-green">
              <Check className="h-4 w-4" /> Saved
            </span>
          )}
          {isAdmin && savedAlready && (
            <Button size="sm" variant="secondary" icon={Trash2} disabled={saving || reading} onClick={resetSheet}>
              Reset
            </Button>
          )}
          {editable && (
            <Button
              size="sm"
              variant="secondary"
              icon={reading ? Loader2 : Wand2}
              disabled={reading}
              onClick={readMaterials}
            >
              {reading ? 'Reading…' : 'Read materials with AI'}
            </Button>
          )}
          {editable && <HelpTip topic="readWithAI" />}
          {editable && (
            <Button size="sm" icon={saving ? Loader2 : Save} disabled={saving || reading} onClick={save}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          )}
        </div>
      </div>

      {editable && !readReport && !reading && (
        <p className="no-print mx-5 mt-4 text-[11px] leading-relaxed text-slate-500">
          <strong>Read materials with AI</strong> opens this submission's Stage 1 incoming design materials — Word,
          Excel, PDF and saved mail — reads what they say, and writes a short description of each into the table
          below. It uses the company's own AI model (Qwen, run by IT), so nothing goes to an outside AI service.
        </p>
      )}

      {reading && (
        <p className="no-print mx-5 mt-4 flex items-center gap-2 text-[11px] text-slate-600">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" />
          {readProgress || 'Reading the incoming design materials…'}
        </p>
      )}

      {readReport?.empty && (
        <div className="no-print mx-5 mt-4 flex gap-2 rounded-lg bg-amber-50 p-3">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <p className="text-[11px] text-amber-800">
            No incoming design material is logged in Stage 1 for this submission, so there is nothing to read. Add
            them in Stage 1, or type the change rows by hand.
          </p>
        </div>
      )}

      {readReport?.items?.length > 0 && (
        <div className="no-print mx-5 mt-4 rounded-lg bg-brand-light/50 p-3">
          <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
            <Sparkles className="h-3.5 w-3.5 text-brand" />
            Read {readReport.items.length} material(s)
            {!readReport.model && <Badge tone="amber">AI model not reachable</Badge>}
          </p>
          <ul className="space-y-1">
            {readReport.items.map((it, i) => (
              <li key={i} className="text-[11px] leading-relaxed">
                <span className="font-medium text-slate-700">{it.fileName}</span>
                {it.skipped ? (
                  <span className="text-amber-700"> — skipped: {it.skipped}</span>
                ) : (
                  <span className="text-slate-500"> — “{it.summary}”</span>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-slate-500">
            Written into the table below. Check each one, edit what is wrong, then Save.
          </p>
        </div>
      )}

      <div className="overflow-x-auto p-5">
        <div className="a4-page mx-auto min-w-[52rem] max-w-5xl bg-white p-8 font-serif text-slate-900 shadow-sm">
          <PrintableSheet
            header={
              <h3 className="flex items-center justify-center gap-1.5 pb-3 text-center text-[15px] font-bold">
                DESIGN QUALITY PLAN
                <HelpTip topic="designChange" />
              </h3>
            }
          >

          <div className="mt-5 flex flex-wrap items-start justify-between gap-6 text-[12px]">
            <div className="space-y-1">
              <div>
                <span className="font-semibold">Project No. :</span> {project.id}
              </div>
              <div className="font-bold">
                Section {section.letter} : {section.title}
              </div>
            </div>
            <div className="space-y-1 text-right">
              <div>
                <span className="font-semibold">Page No. :</span> {pageNo ?? '—'} of {pageTotal ?? '—'}
              </div>
              <div className="flex items-center justify-end gap-2">
                <span className="font-semibold">Revision :</span>
                <input
                  className={clsx(cellInput, 'w-16 text-center')}
                  value={sheet.header.revision || ''}
                  disabled={dis}
                  onChange={(e) => patch((s) => ({ ...s, header: { ...s.header, revision: e.target.value } }))}
                />
                <span className="font-semibold">Date :</span>
                <input
                  type="date"
                  className={clsx(cellInput, 'w-32')}
                  value={sheet.header.date || ''}
                  disabled={dis}
                  onChange={(e) => patch((s) => ({ ...s, header: { ...s.header, date: e.target.value } }))}
                />
              </div>
            </div>
          </div>

          {/* The change table carries long prose and the verification list is
              narrow fixed text, so they do not deserve equal width. */}
          <div className="print-stack mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* ----- DESIGN CHANGE ----- */}
            <div className="lg:col-span-7">
              <p className="mb-1 text-center text-[13px] font-bold">DESIGN CHANGE</p>
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr>
                    <th className="w-8 border border-slate-500 px-1 py-1">Item</th>
                    <th className="border border-slate-500 px-1 py-1">Description of Change</th>
                    <th className="w-48 border border-slate-500 px-1 py-1">Reference / Instruction</th>
                    {editable && <th className="w-6" />}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border border-slate-500" />
                    <td className="border border-slate-500 px-1.5 py-1 font-semibold" colSpan={2}>
                      {sheet.header.submissionLabel}
                    </td>
                    {editable && <td />}
                  </tr>
                  {sheet.rows.map((r, i) => (
                    <tr key={r.id}>
                      <td className="border border-slate-500 px-1 py-1 text-center tabular-nums">{i + 1}</td>
                      <td className="border border-slate-500 p-0">
                        <textarea
                          rows={2}
                          className={clsx(cellInput, 'resize-none')}
                          value={r.description}
                          disabled={dis}
                          onChange={(e) => setRow(r.id, { description: e.target.value })}
                        />
                      </td>
                      <td className="border border-slate-500 p-0 align-top">
                        <input
                          className={cellInput}
                          value={r.reference}
                          disabled={dis}
                          onChange={(e) => setRow(r.id, { reference: e.target.value })}
                        />
                        {r.incomingRef?.fileUrl && (
                          <div className="px-1.5 pb-1">
                            <FileLinkShare
                              label={r.incomingRef.fileName?.slice(0, 26) || 'Open file'}
                              fileUrl={r.incomingRef.fileUrl}
                              fileName={r.incomingRef.fileName}
                            />
                          </div>
                        )}
                      </td>
                      {editable && (
                        <td className="text-center">
                          <button
                            onClick={() => patch((s) => ({ ...s, rows: s.rows.filter((x) => x.id !== r.id) }))}
                            className="text-slate-300 hover:text-status-red"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              {editable && (
                <button
                  onClick={() => patch((s) => ({ ...s, rows: [...s.rows, makeChangeRow()] }))}
                  className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-brand hover:underline"
                >
                  <Plus className="h-3 w-3" /> Add change row
                </button>
              )}

              {/* Issue numbers, resolved from the Outgoing Register. */}
              <div className="mt-4 space-y-1.5 text-[12px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span>Drawings refer to Register_Dwg. Issue No. :</span>
                  {dwgIssue ? (
                    <FileLinkShare label={dwgIssue.no} fileUrl={dwgIssue.fileUrl} fileName={dwgIssue.fileName} />
                  ) : (
                    <Badge tone="amber">not in register yet</Badge>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span>Calculation refer to Register_Cal. Issue No. :</span>
                  {calIssue ? (
                    <FileLinkShare label={calIssue.no} fileUrl={calIssue.fileUrl} fileName={calIssue.fileName} />
                  ) : (
                    <Badge tone="amber">not in register yet</Badge>
                  )}
                </div>
              </div>

              {/* Sits under the change table so the left column is not left
                  half-empty while the right one runs long. */}
              <div className="mt-4">
                <p className="text-[12px] font-semibold">Remarks :</p>
                <textarea
                  rows={4}
                  className={clsx(cellInput, 'mt-1 resize-none border border-slate-300')}
                  value={sheet.remarks || ''}
                  disabled={dis}
                  onChange={(e) => patch((s) => ({ ...s, remarks: e.target.value }))}
                />
              </div>
            </div>

            {/* ----- Design Verification and Review ----- */}
            <div className="lg:col-span-5">
              <p className="mb-1 text-center text-[13px] font-bold">Design Verification and Review</p>
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr>
                    <th className="w-6 border border-slate-500 px-1 py-1" />
                    <th className="border border-slate-500 px-1 py-1 text-left">Item</th>
                    <th className="w-12 border border-slate-500 px-1 py-1">Yes</th>
                    <th className="w-12 border border-slate-500 px-1 py-1">No</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((label, i) => (
                    <tr key={i}>
                      <td className="border border-slate-500 px-1 py-1 text-center tabular-nums">{i + 1}.</td>
                      <td className="border border-slate-500 px-1.5 py-1">{label}</td>
                      {['yes', 'no'].map((v) => (
                        <td key={v} className="border border-slate-500 text-center">
                          <input
                            type="radio"
                            name={`ver-${active}-${i}`}
                            className="h-3.5 w-3.5 border-slate-300 bg-sky-50 text-brand focus:ring-brand"
                            checked={sheet.verification?.[i] === v}
                            disabled={dis}
                            onChange={() =>
                              patch((s) => ({ ...s, verification: { ...s.verification, [i]: v } }))
                            }
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>

            </div>
          </div>

          {/* ----- Sign-off. Three columns side by side, each with a blank box
                   left for a physical signature — the sheet is printed and
                   signed by hand. (The obsolete Internal Approval stamp-off
                   block is gone.) ----- */}
          <div className="mt-6 grid grid-cols-1 gap-4 border-t border-slate-300 pt-4 sm:grid-cols-3">
            {[
              ['Prepared By', 'preparedBy', 'preparedDate', SIGNATORY_TITLES.prepared],
              ['Reviewed By', 'reviewedBy', 'reviewedDate', SIGNATORY_TITLES.checked],
              ['Approved By', 'approvedBy', 'approvedDate', SIGNATORY_TITLES.approved],
            ].map(([label, nameKey, dateKey, title]) => (
              <div key={nameKey} className="text-[12px]">
                <p className="font-semibold">{label}</p>
                {/* Deliberately empty: this is where the pen goes. */}
                <div className="mt-1 h-14 border-b border-slate-500" />
                <input
                  className={clsx(cellInput, 'mt-1 font-medium')}
                  value={sheet.signoff?.[nameKey] || ''}
                  disabled={dis}
                  onChange={(e) => patch((s) => ({ ...s, signoff: { ...s.signoff, [nameKey]: e.target.value } }))}
                />
                <p className="mt-0.5 text-[10px] leading-tight text-slate-500">{title}</p>
                <div className="mt-1.5 flex items-center gap-1">
                  <span className="shrink-0 text-[11px]">Date :</span>
                  <input
                    type="date"
                    className={clsx(cellInput, 'flex-1 border-b border-slate-300')}
                    value={sheet.signoff?.[dateKey] || ''}
                    disabled={dis}
                    onChange={(e) => patch((s) => ({ ...s, signoff: { ...s.signoff, [dateKey]: e.target.value } }))}
                  />
                </div>
              </div>
            ))}
          </div>
          </PrintableSheet>
        </div>
      </div>
    </div>
  );
}
