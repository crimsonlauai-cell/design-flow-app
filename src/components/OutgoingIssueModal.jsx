import { useEffect, useRef, useState } from 'react';
import { Loader2, Save, Plus, X, ScanLine, AlertTriangle, FileText, PenLine } from 'lucide-react';
import { RECORD_TYPES, DOC_TYPES, STAGES } from '../models/schema';
import { useStore } from '../store/useStore';
import { getStorage, base64ToBytes } from '../services/storage';
import { extractDrawingsSmart } from '../lib/drawingExtract';
import { splitDrawingSet } from '../lib/drawingSplit';
import { extractReportCover } from '../lib/reportCover';
import {
  REPORT_SHEET,
  normalizeRegister,
  applyIssue,
  applyReportIssue,
  nextIssueNo,
  prefixFor,
  abbrevFor,
  reportTitleFor,
  nextReportRefNo,
} from '../models/outgoingRegister';
import { Badge, Button, Input, Modal } from './ui';
import HelpTip from './HelpTip';

// ---------------------------------------------------------------------------
// Completing Stage 2 means the package went OUT to the authority, which is
// exactly what the Outgoing Register records. This reads the issued drawings
// PDF, extracts one row per sheet, and shows it for review — nothing is written
// to the register until Save, in line with the app-wide save gate.
//
// The issue date is copied from the issued version's own key date, not from
// today, so a back-dated submission registers on the date it actually went out.
// ---------------------------------------------------------------------------

/** The newest Stage 2 issued version for a document type. */
function latestIssued(records, docType) {
  return (
    (records || [])
      .filter(
        (r) =>
          r.type === RECORD_TYPES.VERSION &&
          r.stage === STAGES.SUBMISSION &&
          r.docType === docType &&
          (r.block || 'submission') === 'submission'
      )
      .sort((a, b) => +new Date(b.timestamp) - +new Date(a.timestamp))[0] || null
  );
}

function Row({ children, onRemove, flag }) {
  return (
    <div
      className={`flex items-start gap-2 rounded-lg px-2 py-1.5 ${
        flag ? 'bg-amber-50' : 'bg-white/70'
      }`}
    >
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

export default function OutgoingIssueModal({ project, pkg, submission, records, onClose, onSaved }) {
  const loadAuditDoc = useStore((s) => s.loadAuditDoc);
  const saveAuditDoc = useStore((s) => s.saveAuditDoc);
  const pushNotification = useStore((s) => s.pushNotification);

  const dwgRec = latestIssued(records, DOC_TYPES.DRAWINGS);
  const rptRec = latestIssued(records, DOC_TYPES.REPORT);

  const [reading, setReading] = useState(true);
  const [readError, setReadError] = useState('');
  const [visionNeeded, setVisionNeeded] = useState(false); // scan found, but no model to read it
  const [usedVision, setUsedVision] = useState(false);
  const [readProgress, setReadProgress] = useState('');
  const [coverSource, setCoverSource] = useState(null); // 'text' | 'vision'
  const [drawings, setDrawings] = useState([]);
  const [register, setRegister] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [splitProgress, setSplitProgress] = useState('');
  const setBytes = useRef(null); // the issued drawing set, as read

  // The Report and the Drawings are SEPARATE documents that merely happen to be
  // issued at the same moment. Each goes to its own sheet, on its own date, and
  // is included only if that document was actually issued — a drawings-only
  // submission must never invent a report row, and vice versa.
  const [includeDrawings, setIncludeDrawings] = useState(!!dwgRec);
  const [includeReport, setIncludeReport] = useState(!!rptRec);
  const [dwgDate, setDwgDate] = useState(dwgRec?.keyDate || '');
  const [rptDate, setRptDate] = useState(rptRec?.keyDate || '');

  // Seeded from the naming convention, then overwritten by whatever the
  // report's own cover says — the register should carry the reference the
  // document actually bears, not one we derived.
  const [reportRows, setReportRows] = useState([]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const reg = normalizeRegister(await loadAuditDoc(project.id, 'outgoing'));
      if (alive) {
        setRegister(reg);
        const key = pkg.type || pkg.id;
        // Only seed a report row when a report was actually issued.
        setReportRows(
          rptRec
            ? [
                {
                  refNo: nextReportRefNo(reg.sheets[REPORT_SHEET], project.id, abbrevFor(key, pkg.name)),
                  title: reportTitleFor(key, pkg.name, submission.name),
                  revision: '-',
                },
              ]
            : []
        );
      }

      // The convention above is only a fallback. What the register should carry
      // is what the report itself says on its cover, so read page 1 and prefer
      // that. Failure here is not worth surfacing — the seeded values stand.
      if (rptRec?.fileUrl) {
        try {
          // A design report can be enormous — the real 1st Amendment sample is
          // 179MB — and the storage layer has no way to ask for page 1 alone.
          // Rather than let the dialog sit there, give up after a while and
          // keep the conventional values.
          const { base64 } = await Promise.race([
            getStorage().fetchDocument(rptRec.fileUrl),
            new Promise((_, reject) =>
              setTimeout(() => reject(new Error('cover read timed out')), 45000)
            ),
          ]);
          const { cover, source } = await extractReportCover(base64ToBytes(base64));
          if (alive && cover && (cover.refNo || cover.title)) {
            setCoverSource(source);
            setReportRows((rows) =>
              rows.map((r, i) =>
                i === 0
                  ? {
                      ...r,
                      refNo: cover.refNo || r.refNo,
                      title: [cover.title, cover.submission && `(${cover.submission})`]
                        .filter(Boolean)
                        .join(' ') || r.title,
                      // Read by sight is a guess; read from the text layer is not.
                      flag: source === 'vision',
                    }
                  : r
              )
            );
          }
        } catch {
          // Keep the conventional reference and title.
        }
      }

      // No drawings is perfectly normal for a report-only issue.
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
        if (alive) setReadError(e.message || 'Could not read the drawings PDF.');
      } finally {
        if (alive) setReading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [project.id, dwgRec?.fileUrl, rptRec?.fileUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  const sheetKey = pkg.type || pkg.id;
  const dwgSheet = register?.sheets?.[sheetKey] || register?.sheets?.Others;
  const rptSheet = register?.sheets?.[REPORT_SHEET];

  const setDwg = (i, patch) =>
    setDrawings((d) => d.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const setRpt = (i, patch) =>
    setReportRows((d) => d.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));

  // Each document contributes only when its own section is included AND it has
  // something to write.
  const usableDrawings = includeDrawings ? drawings.filter((d) => d.drawingNo.trim()) : [];
  const usableReports = includeReport ? reportRows.filter((r) => r.refNo.trim() || r.title.trim()) : [];
  const willWriteDrawings = usableDrawings.length > 0 && !!dwgDate;
  const willWriteReport = usableReports.length > 0 && !!rptDate;
  const canSave = (willWriteDrawings || willWriteReport) && !saving;

  const save = async () => {
    setSaving(true);
    let uploaded = []; // single-drawing files made by this save, taken back if it fails
    try {
      const next = { ...register, sheets: { ...register.sheets } };

      // One PDF per drawing, cut from the issued set at the page the reader
      // found it on (SCL, 2026-12-21). Named after the issue this save is
      // about to create.
      let singles = new Map();
      if (willWriteDrawings && setBytes.current) {
        const issueNo = nextIssueNo(next.sheets[sheetKey] || dwgSheet || { issues: [] }, sheetKey);
        const split = await splitDrawingSet({
          bytes: setBytes.current,
          setFileUrl: dwgRec.fileUrl,
          projectId: project.id,
          tag: issueNo,
          entries: usableDrawings.map((d) => ({ drawingNo: d.drawingNo.trim(), revision: (d.revision || '-').trim(), page: d.page })),
          onProgress: (done, total) => setSplitProgress(`Cutting single drawings ${done} / ${total}…`),
        });
        singles = split.files;
        uploaded = split.uploaded;
      }
      const src = (rec) => ({ packageId: pkg.id, submissionId: submission.id, version: rec?.version || '' });

      if (willWriteDrawings) {
        next.sheets[sheetKey] = applyIssue(next.sheets[sheetKey] || dwgSheet, sheetKey, {
          date: dwgDate,
          source: src(dwgRec),
          // Lets the register's Issue No. link straight back to the drawings.
          file: { fileUrl: dwgRec?.fileUrl, fileName: dwgRec?.fileName },
          entries: usableDrawings.map((d) => ({
            drawingNo: d.drawingNo.trim(),
            drawingTitle: d.drawingTitle.trim(),
            revision: (d.revision || '-').trim(),
            file: singles.get(d.drawingNo.trim()) || null,
          })),
        });
      }
      if (willWriteReport) {
        next.sheets[REPORT_SHEET] = applyReportIssue(next.sheets[REPORT_SHEET], {
          date: rptDate,
          source: src(rptRec),
          file: { fileUrl: rptRec?.fileUrl, fileName: rptRec?.fileName },
          entries: usableReports.map((r) => ({
            refNo: r.refNo.trim(),
            title: r.title.trim(),
            revision: (r.revision || '-').trim(),
          })),
        });
      }

      await saveAuditDoc(project.id, 'outgoing', next);
      pushNotification({
        kind: 'system',
        title: 'Outgoing Register updated',
        body: [
          willWriteDrawings ? `${pkg.name}: ${usableDrawings.length} drawing(s) on ${dwgDate}` : null,
          willWriteReport ? `Report: ${usableReports.length} row(s) on ${rptDate}` : null,
        ]
          .filter(Boolean)
          .join(' · '),
      });
      onSaved?.();
      onClose();
    } catch (e) {
      // The register was not written, so the cut drawings would point nowhere.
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
      title="Update Outgoing Register"
      help="outgoingRegister"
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
            {saving ? 'Saving…' : 'Save to Register'}
          </Button>
        </>
      }
    >
      <p className="mb-4 text-xs leading-relaxed text-slate-500">
        Stage 2 is complete, so this package has gone out. The Report and the Drawings are separate documents
        with their own register sheets — tick only the ones that actually went out. Nothing is saved until you
        press <strong>Save to Register</strong>.
      </p>

      {/* ----- Drawings, read from the issued PDF ----- */}
      <label className="mb-2 flex flex-wrap items-center gap-2 text-sm font-bold text-slate-800">
        <input
          type="checkbox"
          checked={includeDrawings}
          disabled={!dwgRec}
          onChange={(e) => setIncludeDrawings(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300 text-brand focus:ring-brand"
        />
        <PenLine className="h-4 w-4 text-brand" />
        Drawings
        {dwgRec ? (
          <Badge tone="slate">{dwgRec.version}</Badge>
        ) : (
          <Badge tone="amber">None issued</Badge>
        )}
        <span className="text-xs font-normal text-slate-500">
          → sheet <Badge tone="blue">{pkg.name}</Badge> issue{' '}
          <Badge tone="slate">{dwgSheet ? nextIssueNo(dwgSheet, sheetKey) : `${prefixFor(sheetKey)}1`}</Badge>
        </span>
        {!reading && !readError && dwgRec && (
          <Badge tone="green">
            <span className="inline-flex items-center gap-1">
              <ScanLine className="h-3 w-3" />
              {drawings.length} page(s) read
            </span>
          </Badge>
        )}
      </label>

      {includeDrawings && dwgRec && (
        <div className="mb-3">
          <Input
            label="Drawings issue date"
            type="date"
            className="max-w-[12rem]"
            value={dwgDate}
            onChange={(e) => setDwgDate(e.target.value)}
          />
        </div>
      )}

      {reading && (
        <p className="flex items-center gap-2 py-6 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          {readProgress || 'Reading the drawings PDF…'}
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
          <ScanLine className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <p className="text-xs text-amber-800">
            <strong>Read from the image.</strong> This PDF has no text layer, so the title blocks were read by
            sight. That is far less reliable than a text layer — <strong>check every row against the drawing
            before saving.</strong>
          </p>
        </div>
      )}
      {!reading && flagged > 0 && (
        <p className="mb-2 text-xs text-amber-700">{flagged} row(s) need checking — highlighted below.</p>
      )}

      {!reading && includeDrawings && (
        <div className="space-y-1.5">
          <div className="flex gap-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <span className="w-10 shrink-0">Page</span>
            <span className="flex w-40 shrink-0 items-center gap-1">Drawing No. <HelpTip topic="drawingsRead" /></span>
            <span className="flex-1">Drawing Title</span>
            <span className="w-20 shrink-0">Rev.</span>
            <span className="w-6 shrink-0" />
          </div>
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

      {/* ----- Report: a separate document, opted in separately ----- */}
      <label className="mb-2 mt-6 flex flex-wrap items-center gap-2 border-t border-white/60 pt-4 text-sm font-bold text-slate-800">
        <input
          type="checkbox"
          checked={includeReport}
          onChange={(e) => setIncludeReport(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300 text-brand focus:ring-brand"
        />
        <FileText className="h-4 w-4 text-brand" />
        Report
        {rptRec ? (
          <Badge tone="slate">{rptRec.version}</Badge>
        ) : (
          <Badge tone="amber">None issued</Badge>
        )}
        <span className="text-xs font-normal text-slate-500">
          → Report sheet issue{' '}
          <Badge tone="slate">{rptSheet ? nextIssueNo(rptSheet, REPORT_SHEET) : 'R1'}</Badge>
        </span>
      </label>

      {!includeReport ? (
        <p className="text-[11px] text-slate-500">
          {rptRec
            ? 'The Report sheet will not be touched.'
            : 'No report was issued at Stage 2, so the Report sheet is left alone. Tick the box if one went out separately.'}
        </p>
      ) : (
        <>
          <div className="mb-3">
            <Input
              label="Report issue date"
              type="date"
              className="max-w-[12rem]"
              value={rptDate}
              onChange={(e) => setRptDate(e.target.value)}
            />
          </div>
          <p className="mb-2 text-[11px] text-slate-500">
            {coverSource === 'text' &&
              'Reference and title read from the report’s own cover page — check them, then edit if the cover is wrong.'}
            {coverSource === 'vision' &&
              'The cover has no text layer, so it was read from the image — check every field before saving.'}
            {!coverSource &&
              'The report’s cover could not be read, so these follow the naming convention. Edit them to match the document.'}
          </p>
          <div className="space-y-1.5">
            <div className="flex gap-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <span className="flex w-40 shrink-0 items-center gap-1">Reference No. <HelpTip topic="reportCoverRead" /></span>
              <span className="flex-1">Report Title</span>
              <span className="w-20 shrink-0">Rev.</span>
              <span className="w-6 shrink-0" />
            </div>
            {reportRows.map((r, i) => (
              <Row key={i} onRemove={() => setReportRows((x) => x.filter((_, k) => k !== i))}>
                <Input
                  className="w-40 shrink-0"
                  placeholder="P4013-FD-08"
                  value={r.refNo}
                  onChange={(e) => setRpt(i, { refNo: e.target.value })}
                />
                <Input
                  className="flex-1"
                  placeholder="Design Submission of Foundation Works (LDBP) (5th Amendment)"
                  value={r.title}
                  onChange={(e) => setRpt(i, { title: e.target.value })}
                />
                <Input
                  className="w-20 shrink-0"
                  value={r.revision}
                  onChange={(e) => setRpt(i, { revision: e.target.value })}
                />
              </Row>
            ))}
            <button
              onClick={() =>
                setReportRows((x) => [
                  ...x,
                  {
                    refNo: nextReportRefNo(rptSheet, project.id, abbrevFor(sheetKey, pkg.name)),
                    title: reportTitleFor(sheetKey, pkg.name, submission.name),
                    revision: '-',
                  },
                ])
              }
              className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-brand hover:underline"
            >
              <Plus className="h-3 w-3" /> Add report row
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
