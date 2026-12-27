import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Save, Loader2, Copy, ClipboardList, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { useStore, submissionKeyOf } from '../../store/useStore';
import { can, ACTIONS } from '../../lib/permissions';
import { ROLES } from '../../models/schema';
import { CHECKLIST_TEMPLATES } from '../../models/checklistTemplates';
import {
  normalizeChecklists,
  buildSheet,
  putSheet,
  getSheet,
  completionOf,
  dropSheet,
} from '../../models/checklist';
import { leaveAudit } from '../../lib/auditGuard';
import { signatoriesFor, backfillSignatories } from '../../lib/signatories';
import { checklistFingerprint } from '../../lib/auditStatus';
import { hasLiveSignature, logEntry, makeSignature, VOID_WARNING } from '../../lib/signing';
import SignSlot from './SignOff';
import PrintableSheet from './PrintableSheet';
import { Badge, Button, EmptyState } from '../ui';
import HelpTip from '../HelpTip';

// ---------------------------------------------------------------------------
// One BD design-submission checklist, laid out as the controlled form: lettered
// sections, printed rows, and a tick (or a free-text "Others") per entry.
//
// The submission picker is here rather than in AuditView because a checklist is
// per SUBMISSION, while every other audit page is per project.
// ---------------------------------------------------------------------------

const boxClass =
  'h-4 w-4 shrink-0 rounded border-slate-300 bg-sky-50 text-brand focus:ring-brand disabled:opacity-60';
const textClass =
  'min-w-0 flex-1 border-b border-slate-300 bg-sky-50 px-1.5 py-0.5 text-[12px] outline-none focus:border-brand disabled:opacity-60';

export default function ChecklistSheet({ project, pkg, submissions = [], initialSubmissionId = null }) {
  const role = useStore((s) => s.role);
  const getAuditDoc = useStore((s) => s.getAuditDoc);
  const loadAuditDoc = useStore((s) => s.loadAuditDoc);
  const mutateAuditDoc = useStore((s) => s.mutateAuditDoc);
  const setAuditDirty = useStore((s) => s.setAuditDirty);
  const setAuditSaveHandler = useStore((s) => s.setAuditSaveHandler);
  const pushNotification = useStore((s) => s.pushNotification);
  const loadSubmission = useStore((s) => s.loadSubmission);

  const pkgType = pkg.type;
  const template = CHECKLIST_TEMPLATES[pkgType];

  const cached = getAuditDoc(project.id, 'checklist');
  const [doc, setDoc] = useState(() => normalizeChecklists(cached));
  const [loaded, setLoaded] = useState(!!cached);
  const [active, setActive] = useState(initialSubmissionId || submissions[0]?.id || null);
  const [sheet, setSheet] = useState(null);
  const [saving, setSaving] = useState(false);
  const [savedTick, setSavedTick] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saveError, setSaveError] = useState('');

  const editable = can(role, ACTIONS.MANAGE);
  const isAdmin = role === ROLES.ADMIN;
  const confirm = useStore((st) => st.confirm);

  const docRef = useRef(doc);
  docRef.current = doc;
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  // Render from cache, always revalidate; unsaved edits win over a late response.
  useEffect(() => {
    let alive = true;
    loadAuditDoc(project.id, 'checklist').then((d) => {
      if (!alive || dirtyRef.current) return;
      setDoc(normalizeChecklists(d));
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [project.id, loadAuditDoc]);

  useEffect(() => {
    if (!submissions.length) return;
    if (!submissions.some((s) => s.id === active)) setActive(submissions[0].id);
  }, [submissions, active]);

  // The date issued to the authority comes from the submission itself, which is
  // not loaded yet when this page is opened from the Dashboard.
  const subState = useStore((s) => (active ? s.submissions[submissionKeyOf(project.id, pkg.id, active)] : null));
  useEffect(() => {
    if (active) loadSubmission(project.id, pkg.id, active);
  }, [project.id, pkg.id, active, loadSubmission]);

  const builtFor = useRef(null);
  // Rebuild the working sheet whenever the target submission or the doc changes.
  useEffect(() => {
    if (!loaded || !active || !subState) return;
    // A late answer must not wipe what is being typed.
    if (builtFor.current === active && dirtyRef.current) return;
    const sub = submissions.find((s) => s.id === active);
    if (!sub) return;
    builtFor.current = active;
    const names = signatoriesFor(project);
    const built = buildSheet(doc, {
      pkgType,
      submissionId: sub.id,
      submissionName: sub.name,
      projectName: project.formalName || project.description || '',
      projectId: project.id,
      // The date this package was actually issued to the authority — the Stage 2
      // completion. It used to read a TARGET date, which quietly printed a plan
      // onto an audit form as though it were a fact.
      issueDate: subState.completion?.[2] || '',
      signatories: names,
    });
    // Sheets saved before the names were derived still hold blanks; fill them.
    const { block, changed } = backfillSignatories(built.footer || {}, names, 'checkedBy');
    setSheet(changed ? { ...built, footer: block } : built);
    // Deliberately NOT marked dirty: the backfill only fills blanks, and
    // flagging it would prompt "unsaved changes" merely for opening a page.
    // The names render every time regardless, and persist on the next save.
    setDirty(false);
  }, [loaded, active, doc, subState, pkgType, submissions, project]);

  // Nothing could clear a checklist before — a sheet filled against the wrong
  // submission had to be un-ticked by hand, item by item, across 96 rows.
  const resetSheet = async () => {
    const ok = await confirm({
      title: 'Reset this checklist?',
      message:
        'Every answer on this submission’s checklist is cleared and the sheet rebuilds from the blank template. Other submissions are untouched. Any signatures on it go too. This is written immediately.',
      confirmLabel: 'Reset checklist',
    });
    if (!ok) return;
    setSaving(true);
    try {
      const next = await mutateAuditDoc(project.id, 'checklist', (raw) => dropSheet(normalizeChecklists(raw), pkgType, active));
      setDoc(normalizeChecklists(next));
      setDirty(false);
      setAuditDirty(false);
    } catch (e) {
      setSaveError(`Not reset. · 未能重設。(${e?.message || e})`);
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    setSaving(true);
    setSaveError('');
    try {
      const before = getSheet(docRef.current, pkgType, active);
      const live = before && hasLiveSignature(before.signatures, checklistFingerprint(before));
      if (live && checklistFingerprint(sheetRef.current) !== checklistFingerprint(before)) {
        const ok = await confirm({ title: 'Save and void the signatures?', message: VOID_WARNING, confirmLabel: 'Save and void' });
        if (!ok) return false;
      }
      // On top of the stored document, keeping whatever has been signed since
      // this page was opened.
      const next = await mutateAuditDoc(project.id, 'checklist', (raw) => {
        const cur = normalizeChecklists(raw);
        const signatures = getSheet(cur, pkgType, active)?.signatures;
        return putSheet(cur, pkgType, active, { ...sheetRef.current, ...(signatures ? { signatures } : {}) });
      });
      setDoc(normalizeChecklists(next));
      setDirty(false);
      setAuditDirty(false);
      setSavedTick(true);
      setTimeout(() => setSavedTick(false), 2500);
      return true;
    } catch (e) {
      pushNotification({ kind: 'system', title: 'Not saved', body: e?.message || String(e) });
      setSaveError('Not saved — nothing was stored. Try again. · 未能儲存，請再試一次。');
      return false;
    } finally {
      setSaving(false);
    }
  };

  /** Sign or withdraw one slot, on top of the stored document. */
  const signSlot = async (slot, sign, expected) => {
    const { currentUser } = useStore.getState();
    const seen = checklistFingerprint(getSheet(docRef.current, pkgType, active));
    const next = await mutateAuditDoc(project.id, 'checklist', (raw) => {
      const cur = normalizeChecklists(raw);
      const stored = getSheet(cur, pkgType, active);
      const fp = checklistFingerprint(stored);
      if (!stored || (sign && fp !== seen)) {
        throw new Error('This document was changed by someone else. Reload and check it before signing. · 文件已被他人修改，請重新載入並核對後再簽。');
      }
      const signatures = { ...(stored.signatures || {}) };
      const old = signatures[slot];
      delete signatures[slot];
      if (sign) signatures[slot] = makeSignature({ by: currentUser, role, expected, fp });
      return {
        ...cur,
        sheets: { ...cur.sheets, [pkgType]: { ...cur.sheets[pkgType], [active]: { ...stored, signatures } } },
        signatureLog: [
          ...(cur.signatureLog || []),
          logEntry({ action: sign ? 'sign' : 'withdraw', target: `${pkgType}/${active}`, slot, by: currentUser, role, signature: signatures[slot] || old }),
        ],
      };
    });
    setDoc(normalizeChecklists(next));
  };

  const touch = () => {
    setDirty(true);
    setAuditDirty(true);
    setAuditSaveHandler(save);
  };
  const setTick = (id, v) => {
    setSheet((s) => ({ ...s, ticks: { ...s.ticks, [id]: v } }));
    touch();
  };
  const setText = (id, v) => {
    setSheet((s) => ({ ...s, texts: { ...s.texts, [id]: v } }));
    touch();
  };
  const setHeader = (patch) => {
    setSheet((s) => ({ ...s, header: { ...s.header, ...patch } }));
    touch();
  };
  const setFooter = (patch) => {
    setSheet((s) => ({ ...s, footer: { ...s.footer, ...patch } }));
    touch();
  };

  const progress = useMemo(() => (sheet ? completionOf(pkgType, sheet) : null), [sheet, pkgType]);

  if (!template) return null;
  if (!submissions.length) {
    return (
      <div className="glass-panel p-6">
        <EmptyState
          icon={ClipboardList}
          title={`No submission in ${pkg.name} yet.`}
          hint="A checklist is filled per submission, so add one first."
        />
      </div>
    );
  }
  if (!loaded || !sheet) return <p className="text-sm text-slate-500">Loading checklist…</p>;

  const dis = !editable;
  const savedSheet = getSheet(doc, pkgType, active);
  const savedFp = checklistFingerprint(savedSheet);
  const signBlocked = !savedSheet?.savedAt
    ? 'Save this sheet first. · 請先儲存。'
    : dirty
      ? 'Save your changes first. · 請先儲存改動。'
      : '';
  const savedAlready = !!getSheet(doc, pkgType, active)?.savedAt;

  return (
    <div className="glass-panel overflow-hidden p-0">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-white/60 px-5 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {submissions.map((s) => {
            const done = !!getSheet(doc, pkgType, s.id)?.savedAt;
            return (
              <button
                key={s.id}
                onClick={() => s.id !== active && leaveAudit(() => setActive(s.id))}
                className={clsx(
                  'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                  active === s.id ? 'bg-brand text-white' : 'bg-white/70 text-slate-600 hover:bg-white'
                )}
              >
                {s.name}
                {done && <Check className={clsx('h-3 w-3', active === s.id ? 'text-white' : 'text-status-green')} />}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-3">
          {progress && (
            <Badge tone={progress.done === progress.total ? 'green' : 'slate'}>
              {progress.done}/{progress.total} ticked
            </Badge>
          )}
          {savedTick && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-status-green">
              <Check className="h-4 w-4" /> Saved
            </span>
          )}
          {isAdmin && savedAlready && (
            <Button size="sm" variant="secondary" icon={Trash2} disabled={saving} onClick={resetSheet}>
              Reset
            </Button>
          )}
          {saveError && <span className="text-xs text-status-red">{saveError}</span>}
          {editable && (
            <Button size="sm" icon={saving ? Loader2 : Save} disabled={saving} onClick={save}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          )}
        </div>
      </div>

      {sheet.copiedFrom && !savedAlready && (
        <div className="no-print mx-5 mt-4 flex gap-2 rounded-lg bg-brand-light/60 p-3">
          <Copy className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
          <p className="text-[11px] leading-relaxed text-slate-600">
            Pre-filled from <strong>{sheet.copiedFrom.label}</strong>, the last saved {pkg.name} checklist. Edit
            anything that changed, then Save — nothing is stored until you do.
          </p>
        </div>
      )}

      {/* A4-ish sheet, print-oriented like the other audit pages. */}
      <div className="overflow-x-auto p-5">
        <div className="a4-page mx-auto min-w-[46rem] max-w-4xl bg-white p-8 font-serif text-slate-900 shadow-sm">
          <PrintableSheet
            header={
              <>
                <div className="flex items-start justify-between gap-4">
                  <h3 className="flex items-center justify-center gap-1.5 text-[15px] font-bold">
                    {template.title}
                    <HelpTip topic="checklist" />
                  </h3>
                  <input
                    className="w-56 border-b border-slate-300 bg-sky-50 px-1.5 py-0.5 text-right text-[12px] outline-none focus:border-brand"
                    value={sheet.header.submissionLabel || ''}
                    disabled={dis}
                    onChange={(e) => setHeader({ submissionLabel: e.target.value })}
                  />
                </div>

                <div className="mt-4 space-y-1.5 pb-3">
                  <div className="flex items-start gap-2 text-[12px]">
                    <span className="w-24 shrink-0 pt-1">Project :</span>
                    <textarea
                      rows={2}
                      className="flex-1 resize-none border-b border-slate-300 bg-sky-50 px-1.5 py-0.5 text-[12px] outline-none focus:border-brand"
                      value={sheet.header.projectName || ''}
                      disabled={dis}
                      onChange={(e) => setHeader({ projectName: e.target.value })}
                    />
                    <span className="w-14 shrink-0 pt-1">Date :</span>
                    <input
                      type="date"
                      className="w-36 shrink-0 border-b border-slate-300 bg-sky-50 px-1.5 py-0.5 text-[12px] outline-none focus:border-brand"
                      value={sheet.header.date || ''}
                      disabled={dis}
                      onChange={(e) => setHeader({ date: e.target.value })}
                    />
                  </div>
                  <div className="flex items-center gap-2 text-[12px]">
                    <span className="w-24 shrink-0">Project No. :</span>
                    <span className="font-semibold">{project.id}</span>
                  </div>
                </div>
              </>
            }
          >
          <div className="mt-5 space-y-2">
            {template.blocks.map((b, i) => {
              if (b.type === 'section') {
                return (
                  <div key={i} className="mt-4 flex gap-2 text-[13px] font-bold">
                    <span className="w-5 shrink-0">{b.letter}</span>
                    <span>{b.title}</span>
                  </div>
                );
              }
              if (b.type === 'subheading') {
                return (
                  <p key={i} className="mt-4 text-[12px] font-semibold underline">
                    {b.title}
                  </p>
                );
              }
              if (b.type === 'note') {
                return (
                  <p key={i} className="pl-7 text-[11px] italic text-slate-500">
                    {b.title}
                  </p>
                );
              }
              if (b.type === 'aside') {
                return (
                  <p key={i} className="mt-2 pl-7 text-[12px] font-semibold">
                    {b.title}
                  </p>
                );
              }
              return (
                <div key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-7 text-[12px]">
                  {b.group && <span className="shrink-0 font-semibold">{b.group}</span>}
                  {b.items.map((it) =>
                    it.text ? (
                      <span key={it.id} className="flex min-w-[16rem] flex-1 items-center gap-1.5">
                        <input
                          type="checkbox"
                          className={boxClass}
                          checked={!!sheet.ticks[it.id]}
                          disabled={dis}
                          onChange={(e) => setTick(it.id, e.target.checked)}
                        />
                        <span className="shrink-0">Others :</span>
                        <input
                          className={textClass}
                          value={sheet.texts[it.id] || ''}
                          disabled={dis}
                          onChange={(e) => setText(it.id, e.target.value)}
                        />
                      </span>
                    ) : (
                      <label key={it.id} className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          className={boxClass}
                          checked={!!sheet.ticks[it.id]}
                          disabled={dis}
                          onChange={(e) => setTick(it.id, e.target.checked)}
                        />
                        {it.label}
                      </label>
                    )
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-8 grid grid-cols-[auto_1fr_1fr_1fr] gap-4 border-t border-slate-300 pt-4 text-[12px]">
            <HelpTip topic="signatories" />
            {[
              ['Prepared by :', 'preparedBy', 'prepared'],
              ['Checked by :', 'checkedBy', 'checked'],
              ['Approved by :', 'approvedBy', 'approved'],
            ].map(([label, key, slot]) => (
              <div key={key} className="space-y-1.5">
                <p>{label}</p>
                <input
                  className="w-full border-b border-slate-300 bg-sky-50 px-1.5 py-0.5 text-[12px] outline-none focus:border-brand"
                  value={sheet.footer?.[key] || ''}
                  disabled={dis}
                  onChange={(e) => setFooter({ [key]: e.target.value })}
                />
                <SignSlot
                  project={project}
                  slot={slot}
                  label={label.replace(' :', '')}
                  signatures={savedSheet?.signatures}
                  fp={savedFp}
                  blocked={signBlocked}
                  printedName={sheet.footer?.[key]}
                  onSign={signSlot}
                />
              </div>
            ))}
          </div>
          <p className="mt-4 text-[11px] text-slate-500">{project.companyNameEnglish || ''}</p>
          </PrintableSheet>
        </div>
      </div>
    </div>
  );
}
