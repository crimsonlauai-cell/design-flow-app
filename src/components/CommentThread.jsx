import { useMemo, useRef, useState } from 'react';
import {
  MessageSquare,
  CornerDownRight,
  Paperclip,
  Download,
  Plus,
  Loader2,
  Save,
  X,
} from 'lucide-react';
import {
  AUTHORITIES,
  DOC_TYPES,
  RECORD_TYPES,
  REVIEWER_DEPARTMENTS,
  STAGES,
  createCommentRecord,
  createReplyRecord,
  entryDate,
} from '../models/schema';
import { useStore } from '../store/useStore';
import { uploadDocument, openDocument, canPreview } from '../lib/upload';
import { can, ACTIONS, canChangeRecord, isDesignRole } from '../lib/permissions';
import { Badge, Button, CompanyHint, EmptyState, GlassCard, Input, Select, TextArea } from './ui';
import RecordActions from './RecordActions';
import ChannelPicker, { CHANNELS, CHANNEL_OTHERS, resolveChannel } from './ChannelPicker';
import { companyNameFor } from '../lib/companyLookup';
import { ShareLinkButton } from './FileActions';
import MailToThread from './MailToThread';
import { localDateOf, todayISO } from '../lib/dates';

// Sentinel for the free-text "Others" source option (Stage 2 External Review).
const OTHERS = 'Others';

// ---------------------------------------------------------------------------
// Comment ↔ Reply thread. Cyclic by design: any number of comment/reply rounds
// may happen within a stage. Every entry links to the document version it
// targets and may carry attachments, satisfying comment/reply traceability.
//
// A comment is "Answered" when a reply exists — derived, never mutated, so the
// record stream stays append-only.
// ---------------------------------------------------------------------------

function defaultSources(stage) {
  if (stage === STAGES.DESIGN) return REVIEWER_DEPARTMENTS;
  if (stage === STAGES.SUBMISSION) return ['Consultant', 'Main Contractor', 'MTR', 'ICE', 'Client', OTHERS];
  return [...AUTHORITIES, OTHERS];
}

// Versions a comment in this stage can be raised against. A reviewer comments on
// the artefact ISSUED to them — which for the external/authority stages was
// produced in the PREVIOUS stage — so the options span more than the current
// stage:
//   Stage 1 (Internal): the Draft (D*) and Submission Design (SD*) issues.
//   Stage 2 (Consultant): the issued Submission Design (SD*, Stage 1) + Reviewed Submission (R*, Stage 2).
//   Stage 3 (Authority): the Reviewed Submission (R*, Stage 2) + Final Submission (F*, Stage 3).
function reviewableVersions(records, stage) {
  const versions = records.filter((r) => r.type === RECORD_TYPES.VERSION);
  const inStage = (st) => versions.filter((r) => r.stage === st);
  const block = (st, b) => versions.filter((r) => r.stage === st && (r.block || 'submission') === b);

  let list;
  if (stage === STAGES.SUBMISSION) {
    list = [...block(STAGES.DESIGN, 'submission'), ...inStage(STAGES.SUBMISSION)];
  } else if (stage === STAGES.AUTHORITY) {
    list = [...inStage(STAGES.SUBMISSION), ...inStage(STAGES.AUTHORITY)];
  } else {
    list = inStage(STAGES.DESIGN);
  }
  // Stage 3 outcome documents (letters, approved drawings) are stored as
  // version records with no version code; they are not something to comment
  // against, and an empty value showed up as a blank option.
  return Array.from(new Set(list.map((r) => r.version).filter(Boolean)));
}

/** What each version prefix stands for (see the version blocks in SubmissionView). */
const VERSION_KIND = [
  [/^SD\d/i, 'Submission Design'],
  [/^D\d/i, 'Draft Design'],
  [/^R\d/i, 'Reviewed Submission'],
  [/^F\d/i, 'Final Submission'],
];
const versionKind = (v) => VERSION_KIND.find(([re]) => re.test(v || ''))?.[1] || '';

/** "SD1 (Submission Design - Foundation · 2nd Amendment)" — the code alone says little (SCL, 2026-12-23). */
export function versionLabel(v, pkg, submission) {
  const kind = versionKind(v);
  const where = [pkg?.name, submission?.name].filter(Boolean).join(' · ');
  const inner = [kind, where].filter(Boolean).join(' - ');
  return inner ? `${v} (${inner})` : v;
}

/** The shorter form for a badge on a comment, which already sits inside its submission. */
const versionBadge = (v) => (versionKind(v) ? `${v} (${versionKind(v)})` : v);

function AttachButton({ onPick, busy, label = 'Attach' }) {
  const ref = useRef(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const picked = Array.from(e.target.files || []);
          e.target.value = '';
          if (picked.length) onPick(picked);
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        icon={busy ? Loader2 : Paperclip}
        disabled={busy}
        onClick={() => ref.current?.click()}
      >
        {label}
      </Button>
    </>
  );
}

// Files picked for a new comment/reply but not yet uploaded. They live in memory
// only — nothing reaches Drive until Save, so abandoning a draft leaves no trace.
function StagedChips({ files, onRemove, disabled }) {
  if (!files?.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {files.map((f, i) => (
        <span
          key={`${f.name}-${i}`}
          className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-dashed border-brand/50 bg-brand-light/40 px-2.5 py-1 text-[11px] font-medium text-slate-600"
        >
          <Paperclip className="h-3 w-3" />
          <span className="max-w-[16rem] truncate">{f.name}</span>
          <button
            onClick={() => onRemove(i)}
            disabled={disabled}
            className="text-slate-500 transition hover:text-status-red disabled:opacity-50"
            title="Remove"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
    </div>
  );
}

// When `editable`, each attachment chip gains a remove (×) button. Adding new
// attachments is handled by the caller's Attach button alongside these chips.
function AttachmentChips({ attachments, editable, onRemove }) {
  if (!attachments?.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {attachments.map((a) => (
        <span
          key={a.fileUrl}
          className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full bg-white/80 px-2.5 py-1 text-[11px] font-medium text-slate-600"
        >
          <button
            onClick={() => openDocument(a.fileUrl, a.fileName)}
            title={canPreview(a.fileName) ? 'Open in a new tab' : 'Download'}
            className="inline-flex min-w-0 items-center gap-1.5 transition hover:text-brand"
          >
            <Download className="h-3 w-3 shrink-0" />
            <span className="max-w-[16rem] truncate" title={a.fileName}>
              {a.originalName || a.fileName}
            </span>
          </button>
          <ShareLinkButton fileUrl={a.fileUrl} displayName={a.originalName || a.fileName} small />
          {editable && (
            <button
              onClick={() => onRemove(a)}
              className="text-slate-500 transition hover:text-status-red"
              title="Remove attachment"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </span>
      ))}
    </div>
  );
}

/** Manual | Email switch above a comment or reply form (SCL, 2026-12-23). */
function EntryTabs({ tab, onTab, disabled }) {
  return (
    <div className="mb-3 inline-flex rounded-lg bg-slate-100 p-1" role="tablist">
      {[
        ['manual', 'Manual'],
        ['email', 'Email'],
      ].map(([id, label]) => (
        <button
          key={id}
          role="tab"
          aria-selected={tab === id}
          disabled={disabled}
          onClick={() => onTab(id)}
          className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
            tab === id ? 'bg-white text-brand shadow-sm' : 'text-slate-500 hover:text-slate-700'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** 25/12/2026, without a time: these are calendar days, not instants. */
const showDay = (iso) => String(iso || '').split('-').reverse().join('/');

/**
 * What is wrong with a comment or reply date. An `error` blocks Save; a `note`
 * only points something out, because back-entered records can be genuinely odd.
 */
function dateProblem(date, commentDate) {
  if (!date) return { error: 'Choose a date. · 請揀日期。' };
  if (date > todayISO()) return { error: 'The date cannot be in the future. · 日期不可遲於今日。' };
  if (commentDate && date < commentDate)
    return { note: `This is earlier than the comment (${showDay(commentDate)}). · 早於意見發出日期，請核對。` };
  return {};
}

/** Comment Issue Date / Reply Date. Defaults to today; the user may correct it. */
function EntryDate({ kind, value, onChange, commentDate, disabled }) {
  const { error, note } = dateProblem(value, commentDate);
  return (
    <div>
      <Input
        label={kind === 'reply' ? 'Reply Date · 回覆日期' : 'Comment Issue Date · 意見發出日期'}
        type="date"
        max={todayISO()}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      {(error || note) && (
        <p className={`mt-1 text-xs ${error ? 'text-red-700' : 'text-amber-700'}`}>{error || note}</p>
      )}
    </div>
  );
}

function ReplyForm({ project, pkg, submission, stage, comment, versionOptions, records = [], onDone }) {
  const role = useStore((s) => s.role);
  const currentUser = useStore((s) => s.currentUser);
  const appendRecord = useStore((s) => s.appendRecord);

  const [content, setContent] = useState('');
  const [linkedVersion, setLinkedVersion] = useState('');
  const [files, setFiles] = useState([]); // staged, uploaded only on Save
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('manual');
  const [mailFiles, setMailFiles] = useState([]); // the mail + kept attachments (Email tab)
  const [mail, setMail] = useState(null); // its headers, kept on the record
  const [blocked, setBlocked] = useState(false); // a duplicate mail not yet overridden
  const [date, setDate] = useState(todayISO); // the day it happened, not the day it was entered

  const save = async () => {
    if (!content.trim() || dateProblem(date).error) return;
    setBusy(true);
    setError('');
    try {
      const attachments = [];
      for (const file of [...mailFiles, ...files]) {
        attachments.push(
          await uploadDocument({
            file,
            project,
            pkg,
            submission,
            stage,
            docType: DOC_TYPES.REPLY,
            version: 'ATT',
          })
        );
      }
      await appendRecord(
        project.id,
        pkg.id,
        submission.id,
        createReplyRecord({
          author: currentUser,
          role,
          stage,
          commentId: comment.id,
          replyDate: date,
          content: content.trim(),
          linkedVersion: linkedVersion || null,
          attachments,
          mail,
        })
      );
      setContent('');
      setFiles([]);
      setMailFiles([]);
      setMail(null);
      setBlocked(false);
      setDate(todayISO());
      setTab('manual');
      onDone?.();
    } catch (e) {
      // Keep everything the user typed and staged. Clearing the form on a
      // failed save would throw their work away twice over.
      setError(e?.message || 'Could not save. · 未能儲存。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 rounded-lg border border-white/70 bg-white/60 p-3">
      <EntryTabs
        tab={tab}
        disabled={busy}
        onTab={(id) => {
          setTab(id);
          // Back to Manual drops the mail: its files must not ride along unseen.
          if (id === 'manual') {
            setMailFiles([]);
            setMail(null);
            setBlocked(false);
            setDate(todayISO());
          }
        }}
      />
      {tab === 'email' && (
        <MailToThread
          mode="reply"
          project={project}
          records={records}
          disabled={busy}
          onFiles={setMailFiles}
          onBlocked={setBlocked}
          onResult={(r) => {
            setMail(r?.mail || null);
            if (r) setContent(r.content);
            setDate(localDateOf(r?.mail?.sentAt) || todayISO());
          }}
        />
      )}
      <TextArea
        rows={tab === 'email' ? 7 : 2}
        placeholder="Write a reply…"
        value={content}
        onChange={(e) => setContent(e.target.value)}
      />
      <div className="mt-2 max-w-xs">
        <EntryDate kind="reply" value={date} onChange={setDate} commentDate={entryDate(comment)} disabled={busy} />
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <select
            value={linkedVersion}
            onChange={(e) => setLinkedVersion(e.target.value)}
            className="min-w-0 max-w-full rounded-lg border border-slate-300 bg-white/70 px-2 py-1.5 text-xs text-slate-700 outline-none focus:border-brand"
          >
            <option value="">Link version…</option>
            {versionOptions.map((v) => (
              <option key={v} value={v}>
                {versionLabel(v, pkg, submission)}
              </option>
            ))}
          </select>
          <AttachButton onPick={(picked) => setFiles((a) => [...a, ...picked])} busy={busy} />
        </div>
        <Button size="sm" icon={busy ? Loader2 : Save} disabled={!content.trim() || !!dateProblem(date).error || busy || (tab === 'email' && blocked)} onClick={save}>
          {busy ? 'Saving…' : 'Save Reply'}
        </Button>
      </div>
      <StagedChips
        files={files}
        disabled={busy}
        onRemove={(i) => setFiles((a) => a.filter((_, idx) => idx !== i))}
      />
      {error && (
        <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs leading-relaxed text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}

function CommentForm({ project, pkg, submission, stage, sources, versionOptions, withChannel, records = [], onDone }) {
  const role = useStore((s) => s.role);
  const currentUser = useStore((s) => s.currentUser);
  const appendRecord = useStore((s) => s.appendRecord);
  const pushNotification = useStore((s) => s.pushNotification);

  // Stage 1: the department is optional (SCL, 2026-12-21) — blank means the
  // comment is simply "Internal". Stage 2: anyone outside the Design Team is
  // commenting as themselves, not recording a consultant's comment, so the
  // source is fixed and no channel is asked for.
  const optionalDept = stage === STAGES.DESIGN;
  const internalOnly = stage === STAGES.SUBMISSION && !isDesignRole(role);
  const showChannel = withChannel && !internalOnly;
  const [source, setSource] = useState(optionalDept ? '' : sources[0] || '');
  const [otherSource, setOtherSource] = useState('');
  const [channel, setChannel] = useState(CHANNELS[0]);
  const [otherChannel, setOtherChannel] = useState('');
  const [content, setContent] = useState('');
  const [linkedVersion, setLinkedVersion] = useState('');
  const [files, setFiles] = useState([]); // staged, uploaded only on Save
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('manual');
  const [mailFiles, setMailFiles] = useState([]); // the mail + kept attachments (Email tab)
  const [mail, setMail] = useState(null); // its headers, kept on the record
  const [blocked, setBlocked] = useState(false); // a duplicate mail not yet overridden
  const [date, setDate] = useState(todayISO); // the day it happened, not the day it was entered
  const [mustPick, setMustPick] = useState(false); // the AI could not tell who it is from

  // Fill the form from the email the AI read (SCL, 2026-12-23).
  const takeMail = (r) => {
    setMail(r?.mail || null);
    // The day they sent it, not the day it is being filed.
    setDate(localDateOf(r?.mail?.sentAt) || todayISO());
    if (!r) {
      setMustPick(false);
      return;
    }
    setContent(r.content);
    if (withChannel) setChannel('Email');
    if (internalOnly) return; // the source is the commenter themself
    if (r.choice) {
      setSource(r.choice);
      setOtherSource(r.choice === OTHERS ? r.otherName : '');
      setMustPick(false);
    } else {
      setSource('');
      setOtherSource('');
      setMustPick(!optionalDept); // a department is optional; a source or authority is not
    }
  };

  // "Others" lets the user name a source (or channel) we don't have a fixed option for.
  const isOther = source === OTHERS;
  const effectiveSource = internalOnly
    ? `Internal — ${currentUser} (${role})`
    : isOther
      ? otherSource.trim()
      : source || (optionalDept ? 'Internal' : '');
  const channelReady = !showChannel || channel !== CHANNEL_OTHERS || otherChannel.trim().length > 0;
  const canSubmit = content.trim() && effectiveSource && channelReady && !dateProblem(date).error && !busy && !(tab === 'email' && blocked);

  const save = async () => {
    if (!content.trim() || !effectiveSource) return;
    setBusy(true);
    setError('');
    try {
      const attachments = [];
      for (const file of [...mailFiles, ...files]) {
        attachments.push(
          await uploadDocument({
            file,
            project,
            pkg,
            submission,
            stage,
            docType: DOC_TYPES.COMMENT,
            version: 'ATT',
          })
        );
      }
      await appendRecord(
        project.id,
        pkg.id,
        submission.id,
        createCommentRecord({
          author: currentUser,
          role,
          stage,
          source: effectiveSource,
          issueDate: date,
          authority: stage === STAGES.AUTHORITY ? effectiveSource : null,
          channel: showChannel ? resolveChannel(channel, otherChannel) : '',
          content: content.trim(),
          linkedVersion: linkedVersion || null,
          attachments,
          mail,
        })
      );
      pushNotification({
        kind: 'comment',
        title: `New comment from ${effectiveSource}`,
        body: content.trim().slice(0, 80),
      });
      setContent('');
      setOtherSource('');
      setChannel(CHANNELS[0]);
      setOtherChannel('');
      setFiles([]);
      setMailFiles([]);
      setMail(null);
      setBlocked(false);
      setMustPick(false);
      setDate(todayISO());
      setTab('manual');
      onDone?.();
    } catch (e) {
      // Keep everything the user typed and staged. Clearing the form on a
      // failed save would throw their work away twice over.
      setError(e?.message || 'Could not save. · 未能儲存。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-white/70 bg-white/60 p-4">
      <EntryTabs
        tab={tab}
        disabled={busy}
        onTab={(id) => {
          setTab(id);
          // Back to Manual drops the mail: its files must not ride along unseen.
          if (id === 'manual') {
            setMailFiles([]);
            setMail(null);
            setBlocked(false);
            setDate(todayISO());
          }
        }}
      />
      {tab === 'email' && (
        <MailToThread
          mode="comment"
          choices={sources}
          choiceKind={stage === STAGES.AUTHORITY ? 'authority' : optionalDept ? 'department' : 'source'}
          project={project}
          records={records}
          disabled={busy}
          onFiles={setMailFiles}
          onBlocked={setBlocked}
          onResult={takeMail}
        />
      )}
      <div className={`grid grid-cols-1 gap-3 ${showChannel ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        <div>
          {internalOnly ? (
            <div>
              <p className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-500">Source</p>
              <p className="rounded-lg border border-slate-200 bg-white/60 px-3 py-2 text-sm text-slate-700">
                {effectiveSource}
              </p>
            </div>
          ) : (
            <>
            <Select
              label={stage === STAGES.AUTHORITY ? 'Authority' : optionalDept ? 'Department (optional)' : 'Source'}
              options={
                optionalDept
                  ? [{ value: '', label: '— none —' }, ...sources]
                  : source
                    ? sources
                    : [{ value: '', label: '— choose —' }, ...sources]
              }
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                setMustPick(false);
              }}
              className={mustPick && !source ? '[&_select]:border-amber-400 [&_select]:bg-amber-50' : ''}
            />
            {mustPick && !source && (
              <p className="mt-1 text-[11px] text-amber-700">
                The AI could not tell who this is from — please choose. · AI 未能判斷來源，請自行揀選。
              </p>
            )}
            </>
          )}
          {!internalOnly && <CompanyHint name={companyNameFor(project, source)} className="mt-1" />}
          {isOther && (
            <Input
              className="mt-2"
              placeholder="Specify source…"
              value={otherSource}
              onChange={(e) => setOtherSource(e.target.value)}
            />
          )}
        </div>
        {showChannel && (
          <ChannelPicker
            channel={channel}
            otherChannel={otherChannel}
            onChannel={setChannel}
            onOther={setOtherChannel}
          />
        )}
        <Select
          label="Against version"
          options={[
            { value: '', label: '— none —' },
            ...versionOptions.map((v) => ({ value: v, label: versionLabel(v, pkg, submission) })),
          ]}
          value={linkedVersion}
          onChange={(e) => setLinkedVersion(e.target.value)}
        />
        <EntryDate kind="comment" value={date} onChange={setDate} disabled={busy} />
      </div>
      <TextArea
        className="mt-3"
        label="Comment"
        rows={tab === 'email' ? 8 : 3}
        placeholder="Describe the comment…"
        value={content}
        onChange={(e) => setContent(e.target.value)}
      />
      <div className="mt-3 flex items-center justify-between">
        <AttachButton onPick={(picked) => setFiles((a) => [...a, ...picked])} busy={busy} label="Attach file" />
        <Button icon={busy ? Loader2 : Save} disabled={!canSubmit} onClick={save}>
          {busy ? 'Saving…' : 'Save Comment'}
        </Button>
      </div>
      <StagedChips
        files={files}
        disabled={busy}
        onRemove={(i) => setFiles((a) => a.filter((_, idx) => idx !== i))}
      />
      {error && (
        <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs leading-relaxed text-rose-700">
          {error}
        </p>
      )}
      <p className="mt-2 text-xs text-slate-500">
        Nothing is uploaded or stored until you save. The date above is the day the comment was issued; when
        it was entered here is recorded separately.
      </p>
    </div>
  );
}

export default function CommentThread({
  project,
  pkg,
  submission,
  stage,
  records = [],
  title = 'Review Comments',
  subtitle = 'Comments and replies may cycle any number of rounds within this stage.',
  sources,
  withChannel = false,
  help,
}) {
  const role = useStore((s) => s.role);
  const currentUser = useStore((s) => s.currentUser);
  const updateRecord = useStore((s) => s.updateRecord);
  const deleteRecord = useStore((s) => s.deleteRecord);
  const deleteFile = useStore((s) => s.deleteFile);
  const pushNotification = useStore((s) => s.pushNotification);
  const confirm = useStore((s) => s.confirm);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null); // { id, kind, content, date } — comment or reply
  const [attachBusy, setAttachBusy] = useState(null); // record id being attached to

  const sourceList = sources || defaultSources(stage);
  const allowComment = can(role, ACTIONS.COMMENT, { stage });
  const allowReply = can(role, ACTIONS.REPLY, { stage });

  const saveEdit = async () => {
    await updateRecord(project.id, pkg.id, submission.id, editing.id, {
      content: editing.content.trim(),
      [editing.kind === 'reply' ? 'replyDate' : 'issueDate']: editing.date,
    });
    setEditing(null);
  };
  const remove = (id) => deleteRecord(project.id, pkg.id, submission.id, id);

  // Add/remove individual attachments on an existing comment or reply. Uploads
  // land in the same Drive folder as the record's own attachments.
  const addAttachment = async (record, picked) => {
    setAttachBusy(record.id);
    try {
      const docType = record.type === RECORD_TYPES.REPLY ? DOC_TYPES.REPLY : DOC_TYPES.COMMENT;
      const added = [];
      for (const file of picked) {
        // eslint-disable-next-line no-await-in-loop
        added.push(await uploadDocument({ file, project, pkg, submission, stage, docType, version: 'ATT' }));
      }
      // One write for the batch, not one per file.
      await updateRecord(project.id, pkg.id, submission.id, record.id, {
        attachments: [...(record.attachments || []), ...added],
      });
    } catch (e) {
      // This sits outside the comment forms, so it has no error line of its own.
      // A notification is better than a failure nobody sees.
      pushNotification({
        kind: 'system',
        title: 'Attachment not saved',
        body: e?.message || 'The upload failed — nothing was attached.',
      });
    } finally {
      setAttachBusy(null);
    }
  };
  const removeAttachment = async (record, att) => {
    const ok = await confirm({
      title: 'Remove attachment',
      message: `Remove the attachment “${att.fileName}”? The file is deleted from Nextcloud for good — this cannot be undone.`,
      confirmLabel: 'Remove',
    });
    if (!ok) return;
    await deleteFile(att.fileUrl);
    await updateRecord(project.id, pkg.id, submission.id, record.id, {
      attachments: (record.attachments || []).filter((a) => a.fileUrl !== att.fileUrl),
    });
  };

  const comments = useMemo(
    () => records.filter((r) => r.type === RECORD_TYPES.COMMENT && r.stage === stage),
    [records, stage]
  );
  const repliesByComment = useMemo(() => {
    const map = {};
    records
      .filter((r) => r.type === RECORD_TYPES.REPLY && r.stage === stage)
      .forEach((r) => {
        (map[r.commentId] ||= []).push(r);
      });
    // Oldest reply first reads naturally in a thread.
    Object.values(map).forEach((list) => list.reverse());
    return map;
  }, [records, stage]);

  // "Open" means nobody has replied yet — the number the Design Team must clear.
  const openCount = useMemo(
    () => comments.filter((c) => !(repliesByComment[c.id] || []).length).length,
    [comments, repliesByComment]
  );

  const versionOptions = useMemo(() => reviewableVersions(records, stage), [records, stage]);

  return (
    <GlassCard
      title={title}
      subtitle={subtitle}
      icon={MessageSquare}
      help={help}
      actions={
        // On a phone the two badges plus the button do not fit on one line, and
        // the row pushed the whole page 15px wider rather than wrapping.
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Badge tone="slate">{comments.length} total</Badge>
          {openCount > 0 && <Badge tone="amber">{openCount} open</Badge>}
          {allowComment && (
            <Button
              size="sm"
              variant={showForm ? 'ghost' : 'primary'}
              icon={showForm ? X : Plus}
              onClick={() => setShowForm((v) => !v)}
            >
              {showForm ? 'Cancel' : 'Add Comment'}
            </Button>
          )}
        </div>
      }
    >
      {showForm && allowComment && (
        <div className="mb-5">
          <CommentForm
            project={project}
            pkg={pkg}
            submission={submission}
            stage={stage}
            sources={sourceList}
            versionOptions={versionOptions}
            withChannel={withChannel}
            records={records}
            onDone={() => setShowForm(false)}
          />
        </div>
      )}

      {comments.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No comments in this stage yet."
          hint={allowComment ? 'Use “Add Comment” to raise the first one.' : undefined}
        />
      ) : (
        <ul className="space-y-4">
          {comments.map((c, i) => {
            const replies = repliesByComment[c.id] || [];
            return (
              <li key={c.id} id={`comment-${c.id}`} className="scroll-mt-28 rounded-xl border border-white/70 bg-white/50 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  {/* Oldest comment is #01 so the number never shifts. */}
                  <span className="text-xs font-bold tabular-nums text-slate-500">
                    #{String(comments.length - i).padStart(2, '0')}
                  </span>
                  <Badge tone="blue">{c.source}</Badge>
                  {c.channel && <Badge tone="slate">via {c.channel}</Badge>}
                  {c.linkedVersion && <Badge tone="slate">vs {versionBadge(c.linkedVersion)}</Badge>}
                  <Badge tone={replies.length ? 'green' : 'amber'}>{replies.length ? 'Answered' : 'Open'}</Badge>
                  <span
                    className="ml-auto text-[11px] text-slate-500"
                    title={`Recorded here ${new Date(c.timestamp).toLocaleString('en-GB')}`}
                  >
                    Issued {showDay(entryDate(c))}
                  </span>
                  {canChangeRecord(role, currentUser, c) && (
                    <RecordActions
                      onEdit={() => setEditing({ id: c.id, kind: 'comment', content: c.content, date: entryDate(c) })}
                      onDelete={() => remove(c.id)}
                    />
                  )}
                </div>
                <CompanyHint name={companyNameFor(project, c.source)} className="mt-0.5" />
                {editing?.id === c.id ? (
                  <div className="mt-2 space-y-2">
                    <TextArea
                      rows={3}
                      value={editing.content}
                      onChange={(e) => setEditing({ ...editing, content: e.target.value })}
                    />
                    <div className="max-w-xs">
                      <EntryDate kind="comment" value={editing.date} onChange={(date) => setEditing({ ...editing, date })} />
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                        Cancel
                      </Button>
                      <Button size="sm" icon={Save} disabled={!editing.content.trim() || !!dateProblem(editing.date).error} onClick={saveEdit}>
                        Save
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{c.content}</p>
                )}
                <p className="mt-1 text-[11px] text-slate-500">
                  Recorded {new Date(c.timestamp).toLocaleString('en-GB')} by {c.author} ({c.role})
                  {c.editedAt && ' · (edited)'}
                </p>
                <AttachmentChips
                  attachments={c.attachments}
                  editable={canChangeRecord(role, currentUser, c)}
                  onRemove={(a) => removeAttachment(c, a)}
                />
                {canChangeRecord(role, currentUser, c) && (
                  <AttachButton onPick={(picked) => addAttachment(c, picked)} busy={attachBusy === c.id} label="Add attachment" />
                )}

                {replies.map((r) => (
                  <div key={r.id} className="mt-3 flex gap-2 border-l-2 border-brand/30 pl-3">
                    <CornerDownRight className="mt-0.5 h-4 w-4 shrink-0 text-brand/50" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-slate-700">{r.author}</span>
                        {r.linkedVersion && <Badge tone="slate">{versionBadge(r.linkedVersion)}</Badge>}
                        <span className="ml-auto text-[11px] text-slate-500">
                          Replied {showDay(entryDate(r))} · recorded {new Date(r.timestamp).toLocaleString('en-GB')}
                          {r.editedAt && ' · (edited)'}
                        </span>
                        {canChangeRecord(role, currentUser, r) && (
                          <RecordActions
                            onEdit={() => setEditing({ id: r.id, kind: 'reply', content: r.content, date: entryDate(r) })}
                            onDelete={() => remove(r.id)}
                          />
                        )}
                      </div>
                      {editing?.id === r.id ? (
                        <div className="mt-1 space-y-2">
                          <TextArea
                            rows={2}
                            value={editing.content}
                            onChange={(e) => setEditing({ ...editing, content: e.target.value })}
                          />
                          <div className="max-w-xs">
                            <EntryDate
                              kind="reply"
                              value={editing.date}
                              onChange={(date) => setEditing({ ...editing, date })}
                              commentDate={entryDate(c)}
                            />
                          </div>
                          <div className="flex justify-end gap-2">
                            <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                              Cancel
                            </Button>
                            <Button size="sm" icon={Save} disabled={!editing.content.trim() || !!dateProblem(editing.date).error} onClick={saveEdit}>
                              Save
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-600">{r.content}</p>
                      )}
                      <AttachmentChips
                        attachments={r.attachments}
                        editable={canChangeRecord(role, currentUser, r)}
                        onRemove={(a) => removeAttachment(r, a)}
                      />
                      {canChangeRecord(role, currentUser, r) && (
                        <AttachButton onPick={(picked) => addAttachment(r, picked)} busy={attachBusy === r.id} label="Add attachment" />
                      )}
                    </div>
                  </div>
                ))}

                {allowReply && (
                  <ReplyForm
                    project={project}
                    pkg={pkg}
                    submission={submission}
                    stage={stage}
                    comment={c}
                    versionOptions={versionOptions}
                    records={records}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </GlassCard>
  );
}
