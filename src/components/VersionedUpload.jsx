import { useRef, useState } from 'react';
import { FileText, PenLine, UploadCloud, Download, Loader2, Clock, Save, X, Check } from 'lucide-react';
import { DOC_TYPES, RECORD_TYPES, createVersionRecord } from '../models/schema';
import { useStore, submissionKeyOf } from '../store/useStore';
import { uploadDocument, downloadDocument } from '../lib/upload';
import { can, ACTIONS, ownsRecord } from '../lib/permissions';
import { Badge, Button, GlassCard, Input, TextArea } from './ui';
import RecordActions from './RecordActions';
import { todayISO } from '../lib/dates';
import HelpTip from './HelpTip';
import UploadProgress from './UploadProgress';
import { draftProgress, slipLabel } from '../lib/targets';
import { isDirectUploadConfigured } from '../services/storage/driveDirect';
import { getStorage } from '../services/storage';

// ---------------------------------------------------------------------------
// Dual-window uploader. Report and Drawings are ALWAYS two separate windows
// with their own button, version counter, and Drive folder — never one combined
// control. This is a hard operating requirement, so it is structural here
// rather than a convention callers have to remember.
//
// Choosing a file only STAGES it. Nothing reaches Drive or the record stream
// until Save — so a mis-picked file, or a change of mind, leaves no trace. The
// staged files for both windows are held here and committed by one Save.
// ---------------------------------------------------------------------------

const WINDOWS = [
  { docType: DOC_TYPES.REPORT, label: 'Report', icon: FileText },
  { docType: DOC_TYPES.DRAWINGS, label: 'Drawings', icon: PenLine },
];

// Scoped to a single block so the Draft and Submission issues in Stage 1 keep
// independent version counters and file lists.
function versionsOf(records, stage, docType, block = 'submission') {
  return records.filter(
    (r) =>
      r.type === RECORD_TYPES.VERSION &&
      r.stage === stage &&
      r.docType === docType &&
      (r.block || 'submission') === block
  );
}

// Presentational: the staging controls for one window plus its saved versions.
// All pending state lives in the parent so a single Save covers the section.
function UploadWindow({
  project,
  pkg,
  submission,
  slot,
  dateLabel,
  allowed,
  staged,
  onStage,
  onClear,
  disabled,
}) {
  const role = useStore((s) => s.role);
  const currentUser = useStore((s) => s.currentUser);
  const updateRecord = useStore((s) => s.updateRecord);
  const flagRecord = useStore((s) => s.flagRecord);

  const inputRef = useRef(null);
  const [editing, setEditing] = useState(null); // { id, note, keyDate }

  const { label, icon: Icon, mine, nextVersion } = slot;

  return (
    <div className="rounded-xl border border-white/70 bg-white/50 p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-light text-brand">
            <Icon className="h-4 w-4" />
          </span>
          <span className="text-sm font-bold text-slate-800">{label}</span>
          <Badge tone="slate">
            {mine.length} file{mine.length === 1 ? '' : 's'}
          </Badge>
        </div>
        <Badge tone="blue">Next: {nextVersion}</Badge>
      </div>

      <input
        ref={inputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onStage({ file });
        }}
      />

      {allowed && !staged && (
        <Button
          variant="secondary"
          className="w-full"
          icon={UploadCloud}
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
        >
          Choose {label} file
        </Button>
      )}
      {!allowed && <p className="text-center text-xs text-slate-500">Your role cannot upload here.</p>}

      {/* Staged, not yet saved — nothing has been written anywhere yet. */}
      {allowed && staged && (
        <div className="rounded-lg border border-dashed border-brand/50 bg-brand-light/40 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <Badge tone="amber">Not saved yet</Badge>
              <p className="mt-1 truncate text-xs font-medium text-slate-700">{staged.file.name}</p>
            </div>
            <button
              onClick={onClear}
              disabled={disabled}
              className="shrink-0 rounded p-1 text-slate-500 transition hover:text-status-red disabled:opacity-50"
              title="Remove staged file" aria-label="Remove staged file"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <Input
            label={dateLabel}
            type="date"
            className="mt-2"
            value={staged.keyDate}
            disabled={disabled}
            onChange={(e) => onStage({ keyDate: e.target.value })}
          />
          <TextArea
            label="Note (optional)"
            rows={2}
            className="mt-2"
            placeholder="e.g. superseded, issued in error…"
            value={staged.note}
            disabled={disabled}
            onChange={(e) => onStage({ note: e.target.value })}
          />
          <button
            onClick={() => inputRef.current?.click()}
            disabled={disabled}
            className="mt-2 text-[11px] font-semibold text-brand hover:underline disabled:opacity-50"
          >
            Choose a different file
          </button>
        </div>
      )}

      <div className="mt-4 space-y-2">
        {mine.length === 0 ? (
          <p className="py-3 text-center text-xs text-slate-500">No {label.toLowerCase()} uploaded yet.</p>
        ) : (
          // Records are newest-first; number them oldest-first so the running
          // number is stable — #01 is always the first file ever uploaded here.
          mine.map((r, i) => {
            const owned = ownsRecord(role, currentUser, r);
            const isEditing = editing?.id === r.id;
            return (
              <div key={r.id} className="rounded-lg bg-white/70 px-3 py-2">
                <div className="flex items-center justify-between">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="mt-0.5 shrink-0 text-xs font-bold tabular-nums text-slate-500">
                      #{String(mine.length - i).padStart(2, '0')}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="slate">{r.version}</Badge>
                        {r.keyDate && (
                          <Badge tone="blue">
                            {dateLabel}: {r.keyDate}
                          </Badge>
                        )}
                        <span className="truncate text-xs font-medium text-slate-700">{r.fileName}</span>
                      </div>
                      {r.note && !isEditing && (
                        <p className="mt-1 whitespace-pre-wrap break-words text-xs text-slate-600">{r.note}</p>
                      )}
                      <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-500">
                        <Clock className="h-3 w-3" />
                        {new Date(r.timestamp).toLocaleString('en-GB')} · {r.author} ({r.role})
                        {r.editedAt && ' · (edited)'}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      onClick={() => downloadDocument(r.fileUrl, r.fileName)}
                      className="rounded-lg p-1.5 text-slate-500 transition hover:bg-brand-light hover:text-brand"
                      title="Download"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                    {owned && (
                      <RecordActions
                        onEdit={() => setEditing({ id: r.id, note: r.note || '', keyDate: r.keyDate || '' })}
                        onDelete={() => flagRecord(project.id, pkg.id, submission.id, r.id)}
                      />
                    )}
                  </div>
                </div>
                {isEditing && (
                  <div className="mt-2 space-y-2">
                    <Input
                      label={dateLabel}
                      type="date"
                      value={editing.keyDate}
                      onChange={(e) => setEditing({ ...editing, keyDate: e.target.value })}
                    />
                    <TextArea
                      rows={2}
                      placeholder="Note for this version (optional) — e.g. superseded, issued in error…"
                      value={editing.note}
                      onChange={(e) => setEditing({ ...editing, note: e.target.value })}
                    />
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        icon={Save}
                        onClick={async () => {
                          await updateRecord(project.id, pkg.id, submission.id, r.id, {
                            note: editing.note.trim(),
                            keyDate: editing.keyDate,
                          });
                          setEditing(null);
                        }}
                      >
                        Save
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

/**
 * @param {string} versionPrefix  D=draft, SD=submission design, R=reviewed, F=final
 * @param {number} versionStart   First index (drafts conventionally start at D0)
 * @param {string} block          'draft' | 'submission' — selects the Drive folder
 *                                and scopes the version counter.
 */
/**
 * Target vs. what happened, on the card where the delivery is actually made.
 * Before anything is up it counts down; after, it states the gap once and stops
 * changing — a slip is a fact about a past date, not a running total.
 */
function DraftTarget({ progress }) {
  const { target, actual, delivered, slipDays, daysLeft } = progress;
  if (delivered) {
    return (
      <Badge tone={slipDays > 0 ? 'red' : 'green'}>
        Target {target} · {slipLabel(slipDays)}
      </Badge>
    );
  }
  if (daysLeft === null) return <Badge tone="slate">Target {target}</Badge>;
  return (
    <Badge tone={daysLeft < 0 ? 'red' : daysLeft <= 3 ? 'amber' : 'slate'}>
      Target {target} ·{' '}
      {daysLeft < 0
        ? `${-daysLeft} day${daysLeft === -1 ? '' : 's'} overdue`
        : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}
    </Badge>
  );
}

export default function VersionedUpload({
  project,
  pkg,
  submission,
  stage,
  records = [],
  title = 'Upload Submission',
  subtitle = 'Report and Drawings must be uploaded separately.',
  versionPrefix = 'D',
  versionStart = 0,
  block = 'submission',
  dateLabel = 'Key date',
  help,
}) {
  const role = useStore((s) => s.role);
  const currentUser = useStore((s) => s.currentUser);
  const appendVersion = useStore((s) => s.appendVersion);
  const pushNotification = useStore((s) => s.pushNotification);
  const versionCounters = useStore(
    (s) => s.submissions[submissionKeyOf(project.id, pkg.id, submission.id)]?.versionCounters
  );

  // { [docType]: { file, keyDate, note } } — held here until Save commits them.
  const [staged, setStaged] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedTick, setSavedTick] = useState(false);

  const allowed = can(role, ACTIONS.UPLOAD, { stage });

  // Version numbers must be monotonic and never reused. Take the high-water mark
  // (from the persisted counter, or inferred from existing records for legacy
  // state) rather than the current count — deleting a version never lowers it.
  const seqOf = (v) => parseInt(String(v).replace(/^\D+/, ''), 10);
  // The Draft Design is the one upload with a date promised against it. The
  // other blocks are recorded, not measured.
  const draft =
    block === 'draft' && submission?.targetDraftDate
      ? draftProgress(submission, { records })
      : null;

  const slots = WINDOWS.map((w) => {
    const mine = versionsOf(records, stage, w.docType, block);
    const counterKey = `${stage}:${w.docType}:${block}`;
    const existingSeqs = mine.map((r) => seqOf(r.version)).filter((n) => !Number.isNaN(n));
    const maxExisting = existingSeqs.length ? Math.max(...existingSeqs) : versionStart - 1;
    const counterVal = versionCounters?.[counterKey] ?? versionStart - 1;
    const nextSeq = Math.max(maxExisting, counterVal) + 1;
    return { ...w, mine, counterKey, nextSeq, nextVersion: `${versionPrefix}${nextSeq}` };
  });

  // The date last saved for each document type, so staging the next file does
  // not send the user back to pick the same date again. A set of drawings
  // issued on one day is uploaded as several files.
  const [lastKeyDate, setLastKeyDate] = useState({});
  const [progress, setProgress] = useState(null);
  // Only the Apps Script pipe has a size ceiling; Nextcloud and direct-to-Drive do not.
  const storage = getStorage();
  const directUpload = !(storage.limitsUploadSize ?? !isDirectUploadConfigured());

  const stageFile = (docType, patch) =>
    setStaged((s) => ({
      ...s,
      [docType]: {
        keyDate: lastKeyDate[docType] || todayISO(),
        note: '',
        ...(s[docType] || {}),
        ...patch,
      },
    }));
  const clearStaged = (docType, keepKeyDate) =>
    setStaged((s) => {
      if (keepKeyDate) setLastKeyDate((d) => ({ ...d, [docType]: keepKeyDate }));
      const next = { ...s };
      delete next[docType];
      return next;
    });

  const pending = slots.filter((sl) => staged[sl.docType]?.file);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      for (const slot of pending) {
        const item = staged[slot.docType];
        const { fileName, fileUrl } = await uploadDocument({
          file: item.file,
          project,
          pkg,
          submission,
          stage,
          docType: slot.docType,
          version: slot.nextVersion,
          block,
          // Report and Drawings go one after the other, so the bar has to say
          // WHICH one is moving — otherwise the second looks like a restart.
          onProgress: (p) => setProgress({ ...p, label: slot.label }),
        });
        const record = createVersionRecord({
          author: currentUser,
          role,
          stage,
          docType: slot.docType,
          version: slot.nextVersion,
          fileName,
          fileUrl,
          block,
          keyDate: item.keyDate,
          note: (item.note || '').trim(),
        });
        await appendVersion(project.id, pkg.id, submission.id, record, slot.counterKey, slot.nextSeq);
        pushNotification({
          kind: 'system',
          title: `${slot.label} ${slot.nextVersion} saved`,
          body: fileName,
        });
        clearStaged(slot.docType, item.keyDate);
      }
      setSavedTick(true);
      setTimeout(() => setSavedTick(false), 2500);
    } catch (err) {
      setError(err.message || 'Save failed — nothing was stored.');
    } finally {
      setSaving(false);
      setProgress(null);
    }
  };

  return (
    <GlassCard
      title={title}
      subtitle={subtitle}
      icon={UploadCloud}
      help={help}
      actions={draft && <DraftTarget progress={draft} />}
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {slots.map((slot) => (
          <UploadWindow
            key={slot.docType}
            project={project}
            pkg={pkg}
            submission={submission}
            slot={slot}
            dateLabel={dateLabel}
            allowed={allowed}
            staged={staged[slot.docType]}
            onStage={(patch) => stageFile(slot.docType, patch)}
            onClear={() => clearStaged(slot.docType)}
            disabled={saving}
          />
        ))}
      </div>

      {allowed && !directUpload && (
        <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
          Large files will fail: uploads are going through Apps Script, which holds the whole file in
          memory and drops requests for minutes at a time. Set VITE_GOOGLE_CLIENT_ID to upload straight
          to Drive.
          <br />
          大檔案將無法上傳：目前經 Apps Script 傳送，該途徑須將整份檔案載入記憶體，且會間歇性中斷數分鐘。
        </p>
      )}

      {allowed && (
        <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-white/60 pt-4">
          {progress && (
            <div className="mr-auto min-w-[16rem] flex-1">
              {progress.label && (
                <p className="mb-0.5 text-[11px] font-semibold text-slate-500">{progress.label}</p>
              )}
              <UploadProgress progress={progress} />
            </div>
          )}
          {error && <p className="mr-auto text-xs text-status-red">{error}</p>}
          {!error && savedTick && (
            <p className="mr-auto inline-flex items-center gap-1 text-xs font-semibold text-status-green">
              <Check className="h-4 w-4" /> Saved
            </p>
          )}
          {!error && !savedTick && (
            <p className="mr-auto flex items-center gap-1 text-xs text-slate-500">
              {pending.length === 0
                ? 'Choose a file to stage it — nothing is uploaded until you save.'
                : `${pending.length} file${pending.length === 1 ? '' : 's'} staged, not yet saved.`}
              <HelpTip topic="saveGate" />
            </p>
          )}
          <Button icon={saving ? Loader2 : Save} disabled={pending.length === 0 || saving} onClick={save}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      )}
    </GlassCard>
  );
}

export { versionsOf };
