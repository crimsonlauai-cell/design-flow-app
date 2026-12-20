import { useEffect, useRef, useState } from 'react';
import { Loader2, Save, Plus, X, ScanLine, AlertTriangle, Mail, PenLine, Stamp } from 'lucide-react';
import { RECORD_TYPES, DOC_TYPES, STAGES } from '../models/schema';
import { useStore } from '../store/useStore';
import { getStorage, base64ToBytes } from '../services/storage';
import { extractDrawingsSmart } from '../lib/drawingExtract';
import {
  normalizeRecord,
  applyDecision,
  nextIssueNo,
  OUTCOME_LETTER,
  LETTER_ROWS,
} from '../models/approvalRegister';
import { Badge, Button, Input, Modal } from './ui';
import HelpTip from './HelpTip';
import { splitDrawingSet, deleteOrphanedSingles } from '../lib/drawingSplit';

// ---------------------------------------------------------------------------
// Records one authority decision into the project's Approval Register. Reads the
// approved drawings set the same way the Outgoing Register reads an issue, and
// links the decision letter so the record opens the real document.
//
// Nothing is written until Save, in line with the app-wide save gate.
// ---------------------------------------------------------------------------

/** The newest Stage 3 outcome document of a given type. */
function latestOutcomeDoc(records, docType) {
  return (
    (records || [])
      .filter((r) => r.type === RECORD_TYPES.VERSION && r.stage === STAGES.AUTHORITY && r.docType === docType)
      .sort((a, b) => +new Date(b.timestamp) - +new Date(a.timestamp))[0] || null
  );
}

function Row({ children, onRemove, flag }) {
  return (
    <div className={`flex items-start gap-2 rounded-lg px-2 py-1.5 ${flag ? 'bg-amber-50' : 'bg-white/70'}`}>
      {children}
      <button
        onClick={onRemove}
        className="mt-1.5 shrink-0 rounded p-1 text-slate-300 transition hover:text-status-red"
        title="Remove row" aria-label="Remove row"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export default function ApprovalRegisterModal({ project, pkg, submission, records, status, date, onClose, onSaved }) {
  const loadProjectDoc = useStore((s) => s.loadProjectDoc);
  const saveProjectDoc = useStore((s) => s.saveProjectDoc);
  const pushNotification = useStore((s) => s.pushNotification);
  const confirm = useStore((s) => s.confirm);

  const letterKey = OUTCOME_LETTER[status];
  const letterMeta = LETTER_ROWS.find((l) => l.key === letterKey);
  const letterRec = letterMeta ? latestOutcomeDoc(records, letterMeta.docType) : null;
  const dwgRec = latestOutcomeDoc(records, DOC_TYPES.APPROVED_DRAWINGS);

  const [reading, setReading] = useState(!!dwgRec?.fileUrl);
  const [readError, setReadError] = useState('');
  const [visionNeeded, setVisionNeeded] = useState(false); // scan found, but no model to read it
  const [usedVision, setUsedVision] = useState(false);
  const [readProgress, setReadProgress] = useState('');
  const [drawings, setDrawings] = useState([]);
  // The decision date: the letter's own date if it has one, else the completion date.
  const [issueDate, setIssueDate] = useState(letterRec?.keyDate || date || '');
  const [record, setRecord] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [splitProgress, setSplitProgress] = useState('');
  const setBytes = useRef(null); // the approved drawing set, as read

  useEffect(() => {
    let alive = true;
    (async () => {
      const doc = normalizeRecord(await loadProjectDoc(project.id, 'approvals'));
      if (alive) setRecord(doc);

      // A disapproval has no approved drawings — the letter alone is the record.
      if (!dwgRec?.fileUrl) {
        if (alive) setReading(false);
        return;
      }
      try {
        const { base64 } = await getStorage().fetchDocument(dwgRec.fileUrl);
        // Kept for Save, which cuts one PDF per drawing out of this set.
        setBytes.current = base64ToBytes(base64);
        // Text layer first; a scanned sheet falls back to reading the image.
        const { rows, usedVision, modelMissing } = await extractDrawingsSmart(
          base64ToBytes(base64),
          { onProgress: (m) => alive && setReadProgress(m) }
        );
        if (!alive) return;
        setVisionNeeded(modelMissing);
        setUsedVision(usedVision);
        setDrawings(
          rows.map((r) => ({
            drawingNo: r.drawingNo,
            drawingTitle: r.drawingTitle,
            revision: r.revision,
            page: r.page,
            flag: r.needsReview,
            reason: r.reviewReason,
            source: r.source,
          }))
        );
      } catch (e) {
        if (alive) setReadError(e.message || 'Could not read the approved drawings PDF.');
      } finally {
        if (alive) setReading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [project.id, dwgRec?.fileUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  const sheetKey = pkg.type || pkg.id;
  const sheet = record?.sheets?.[sheetKey];
  // Re-running for the same submission restates its decision rather than adding
  // a second one — the letter and the stamped drawings usually arrive apart.
  const existing = (sheet?.issues || []).find(
    (i) => i.source?.submissionId === submission.id && i.source?.packageId === pkg.id
  );

  const setDwg = (i, patch) => setDrawings((d) => d.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  const usableDrawings = drawings.filter((d) => d.drawingNo.trim());
  const canSave = !!issueDate && !!letterKey && !saving;

  const save = async () => {
    // A submission version appears ONCE in the Approval Register — unlike a
    // drawing revision, which may legitimately repeat across decisions. So a
    // second save for the same submission is a restatement, and the user has to
    // say whether to replace what is already recorded.
    if (existing) {
      const ok = await confirm({
        title: 'Overwrite this decision?',
        message: `${pkg.name} · ${submission.name} is already recorded as decision ${existing.no}${
          existing.date ? ` on ${existing.date}` : ''
        }. A submission version appears only once here, so saving replaces that entry — only this column, leaving other decisions untouched.`,
        confirmLabel: 'Overwrite',
      });
      if (!ok) return;
    }
    setSaving(true);
    let uploaded = []; // single-drawing files made by this save, taken back if it fails
    try {
      const next = { ...record, sheets: { ...record.sheets } };
      // One PDF per approved drawing (SCL, 2026-12-21), e.g.
      // P4013_FD-01_Rev E_(Approved 2026-03-15).pdf.
      let singles = new Map();
      if (usableDrawings.length && setBytes.current && dwgRec?.fileUrl) {
        const split = await splitDrawingSet({
          bytes: setBytes.current,
          setFileUrl: dwgRec.fileUrl,
          projectId: project.id,
          tag: `${status === 'Approved' ? 'Approved' : status} ${issueDate}`,
          entries: usableDrawings.map((d) => ({ drawingNo: d.drawingNo.trim(), revision: (d.revision || '-').trim(), page: d.page })),
          onProgress: (done, total) => setSplitProgress(`Cutting single drawings ${done} / ${total}…`),
        });
        singles = split.files;
        uploaded = split.uploaded;
      }
      next.sheets[sheetKey] = applyDecision(next.sheets[sheetKey], sheetKey, {
        date: issueDate,
        outcome: status,
        source: { packageId: pkg.id, submissionId: submission.id },
        file: { fileUrl: dwgRec?.fileUrl, fileName: dwgRec?.fileName },
        letter: {
          date: letterRec?.keyDate || issueDate,
          fileUrl: letterRec?.fileUrl,
          fileName: letterRec?.fileName,
        },
        entries: usableDrawings.map((d) => ({
          drawingNo: d.drawingNo.trim(),
          drawingTitle: d.drawingTitle.trim(),
          revision: (d.revision || '-').trim(),
          file: singles.get(d.drawingNo.trim()) || null,
        })),
      });
      await saveProjectDoc(project.id, 'approvals', next);
      // Overwriting a decision replaces its drawings: the old cut files go.
      await deleteOrphanedSingles(record, next);
      pushNotification({
        kind: 'system',
        title: 'Approval Register updated',
        body: `${pkg.name} · ${status} on ${issueDate}${
          usableDrawings.length ? ` · ${usableDrawings.length} drawing(s)` : ''
        }`,
      });
      onSaved?.();
      onClose();
    } catch (e) {
      await Promise.all(uploaded.map((u) => getStorage().deleteDocument(u).catch(() => {})));
      setSaveError(e?.message || 'Could not save the register.');
    } finally {
      setSaving(false);
      setSplitProgress('');
    }
  };

  const flagged = drawings.filter((d) => d.flag).length;

  return (
    <Modal
      open
      title="Generate Approval Register"
      help="approvalRegisterPanel"
      onClose={onClose}
      width="max-w-5xl"
      footer={
        <>
          {(splitProgress || saveError) && (
            <span className={`mr-auto text-xs ${saveError ? 'text-status-red' : 'text-slate-500'}`}>
              {saveError || splitProgress}
            </span>
          )}
          <Button variant="secondary" onClick={onClose}>
            Skip for now
          </Button>
          <Button icon={saving ? Loader2 : Save} disabled={!canSave} onClick={save}>
            {saving ? 'Saving…' : 'Save to Approval Register'}
          </Button>
        </>
      }
    >
      <p className="mb-4 text-xs leading-relaxed text-slate-500">
        The authority decided <strong>{status}</strong> on this package, so it goes into the project's Approval
        Record. Review what will be written — nothing is saved until you press{' '}
        <strong>Save to Approval Register</strong>.
      </p>

      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-lg bg-white/60 p-3">
        <Input
          label="Decision date"
          type="date"
          className="max-w-[12rem]"
          value={issueDate}
          onChange={(e) => setIssueDate(e.target.value)}
        />
        <div className="pb-1 text-xs text-slate-500">
          Sheet <Badge tone="blue">{pkg.name}</Badge> → decision{' '}
          <Badge tone="slate">
            {existing ? existing.no : nextIssueNo(sheet)}
          </Badge>{' '}
          · <Badge tone={status === 'Approved' ? 'green' : 'red'}>{status}</Badge>
          {existing && (
            <>
              {' '}
              · <Badge tone="amber">Updates the existing entry</Badge>
            </>
          )}
        </div>
      </div>

      {/* ----- The decision letter (one of the two fixed rows) ----- */}
      <h4 className="mb-2 flex flex-wrap items-center gap-2 text-sm font-bold text-slate-800">
        <Mail className="h-4 w-4 text-brand" />
        {letterMeta?.label || 'Decision letter'}
        {letterRec ? (
          <Badge tone="green">Linked</Badge>
        ) : (
          <Badge tone="amber">No file uploaded</Badge>
        )}
      </h4>
      <p className="mb-4 text-[11px] leading-relaxed text-slate-500">
        {letterRec ? (
          <>
            Will link to <span className="font-medium text-slate-700">{letterRec.fileName}</span>
            {letterRec.keyDate && <> · letter dated {letterRec.keyDate}</>}
          </>
        ) : (
          <>
            The {letterMeta?.label} row will be marked for this decision, but with no file to open. Upload the
            letter in Stage 3 first if you want the link.
          </>
        )}
      </p>

      {/* ----- Approved drawings ----- */}
      <h4 className="mb-2 flex flex-wrap items-center gap-2 border-t border-white/60 pt-4 text-sm font-bold text-slate-800">
        <PenLine className="h-4 w-4 text-brand" />
        Approved Drawings
        {dwgRec ? <Badge tone="slate">{dwgRec.fileName?.slice(-28)}</Badge> : <Badge tone="amber">None</Badge>}
        {!reading && !readError && dwgRec && (
          <Badge tone="green">
            <span className="inline-flex items-center gap-1">
              <ScanLine className="h-3 w-3" />
              {drawings.length} page(s) read
            </span>
          </Badge>
        )}
      </h4>

      {reading && (
        <p className="flex items-center gap-2 py-6 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          {readProgress || 'Reading the approved drawings…'}
        </p>
      )}
      {!dwgRec && !reading && (
        <p className="mb-2 text-[11px] leading-relaxed text-slate-500">
          No stamped drawings were uploaded for this decision — normal for a disapproval. The record will hold the
          letter row only. You can still add rows by hand.
        </p>
      )}
      {readError && <p className="mb-3 text-xs text-status-red">{readError}</p>}
      {visionNeeded && (
        <div className="mb-3 flex gap-2 rounded-lg bg-amber-50 p-3">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <p className="text-xs text-amber-800">
            This PDF is scanned or image-only, so there is no text to read — and the AI model is not
            reachable right now to read it by sight. Type the rows in below.
          </p>
        </div>
      )}
      {usedVision && (
        <div className="mb-3 flex gap-2 rounded-lg bg-amber-50 p-3">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <p className="text-xs text-amber-800">
            <strong>Read from the image.</strong> This PDF has no text layer, so the title blocks were read by
            sight. That is far less reliable than a text layer — <strong>check every row against the drawing
            before saving.</strong>
          </p>
        </div>
      )}
      {!reading && flagged > 0 && (
        <p className="mb-2 text-xs text-amber-700">{flagged} row(s) came back incomplete — highlighted below.</p>
      )}

      {!reading && (
        <div className="space-y-1.5">
          {drawings.length > 0 && (
            <div className="flex gap-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <span className="w-10 shrink-0">Page</span>
              <span className="flex w-40 shrink-0 items-center gap-1">Drawing No. <HelpTip topic="drawingsRead" /></span>
              <span className="flex-1">Drawing Title</span>
              <span className="w-20 shrink-0">Rev.</span>
              <span className="w-6 shrink-0" />
            </div>
          )}
          {drawings.map((d, i) => (
            <Row key={i} flag={d.flag} onRemove={() => setDrawings((x) => x.filter((_, k) => k !== i))}>
              <span className="w-10 shrink-0 pt-2 text-xs tabular-nums text-slate-500">{d.page ?? '—'}</span>
              <Input
                className="w-40 shrink-0"
                value={d.drawingNo}
                onChange={(e) => setDwg(i, { drawingNo: e.target.value })}
              />
              <Input
                className="flex-1"
                value={d.drawingTitle}
                onChange={(e) => setDwg(i, { drawingTitle: e.target.value })}
              />
              <Input
                className="w-20 shrink-0"
                value={d.revision}
                onChange={(e) => setDwg(i, { revision: e.target.value })}
              />
            </Row>
          ))}
          <button
            onClick={() => setDrawings((x) => [...x, { drawingNo: '', drawingTitle: '', revision: '-' }])}
            className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-brand hover:underline"
          >
            <Plus className="h-3 w-3" /> Add drawing row
          </button>
        </div>
      )}

      <p className="mt-5 flex items-start gap-2 rounded-lg bg-brand-light/50 p-3 text-[11px] leading-relaxed text-slate-600">
        <Stamp className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
        The Approval Register lives on the project page, not in the ISO 9001 audit set.
      </p>
    </Modal>
  );
}
