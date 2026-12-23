import { useRef, useState } from 'react';
import {
  Inbox,
  UploadCloud,
  Download,
  Eye,
  Loader2,
  Save,
  X,
  Check,
  Mail,
  Files,
  ChevronRight,
  Paperclip,
} from 'lucide-react';
import { RECORD_TYPES, createIncomingRecord } from '../models/schema';
import { useStore } from '../store/useStore';
import { uploadDocument, downloadDocument, openDocument, canPreview } from '../lib/upload';
import { can, ACTIONS, canChangeRecord } from '../lib/permissions';
import { Badge, Button, CompanyHint, EmptyState, GlassCard, Input, Select, TextArea } from './ui';
import RecordActions from './RecordActions';
import ChannelPicker, { CHANNELS, CHANNEL_OTHERS, isPresetChannel, resolveChannel } from './ChannelPicker';
import { companyNameFor } from '../lib/companyLookup';
import { todayISO } from '../lib/dates';
import UploadProgress from './UploadProgress';
import EmailIntake from './EmailIntake';
import { isMailFile } from '../lib/mailParse';
import FileActions from './FileActions';

// ---------------------------------------------------------------------------
// Incoming design materials (Stage 1 entry point). Not a Submission, so the
// dual-window rule does not apply here — this is raw material received from an
// external party, tracked for provenance, channel, date, and an optional remark.
//
// Choosing a file only stages it; nothing reaches Drive or the record stream
// until Save.
// ---------------------------------------------------------------------------

// SCL, 2026-12-23. "Others" opens a free-text box for anyone not listed.
const PROVIDERS = ['Client', 'Architect', 'Consultant', 'E&M', 'Main Contractor', 'Site', 'Others'];
const PROVIDER_OTHERS = 'Others';
const isPresetProvider = (v) => PROVIDERS.includes(v) && v !== PROVIDER_OTHERS;
const resolveProvider = (choice, other) => (choice === PROVIDER_OTHERS ? String(other || '').trim() : choice);

// Records logged through the Email tab name the company itself, not one of
// the roles above, and are edited as free text.
const isFreeProvider = (r) => !!r.mail;

const TABS = [
  { id: 'files', label: 'Files', icon: Files },
  { id: 'email', label: 'Email', icon: Mail },
];

export default function IncomingMaterials({ project, pkg, submission, stage, records = [] }) {
  const role = useStore((s) => s.role);
  const currentUser = useStore((s) => s.currentUser);
  const appendRecord = useStore((s) => s.appendRecord);
  const updateRecord = useStore((s) => s.updateRecord);
  const deleteRecord = useStore((s) => s.deleteRecord);

  const inputRef = useRef(null);
  const [provider, setProvider] = useState(PROVIDERS[0]);
  const [otherProvider, setOtherProvider] = useState('');
  const [channel, setChannel] = useState(CHANNELS[0]);
  const [otherChannel, setOtherChannel] = useState('');
  const [receivedDate, setReceivedDate] = useState(todayISO());
  const [remark, setRemark] = useState('');
  // Materials arrive in batches from one sender on one day, so several files
  // share the same provider, channel and date. Each still becomes its own
  // record — one file, one piece of incoming material.
  const [stagedFiles, setStagedFiles] = useState([]); // picked, not yet uploaded
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [savedTick, setSavedTick] = useState(false);
  const [progress, setProgress] = useState(null);
  const [editing, setEditing] = useState(null); // { id, provider, channel, otherChannel, receivedDate, remark }
  const [tab, setTab] = useState('files');
  // Entries are folded to one line each; these are the ones opened.
  const [open, setOpen] = useState(() => new Set());
  const toggle = (id) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const items = records.filter((r) => r.type === RECORD_TYPES.INCOMING);
  const allowed = can(role, ACTIONS.UPLOAD, { stage });

  const uploadChannelReady =
    (channel !== CHANNEL_OTHERS || otherChannel.trim().length > 0) &&
    (provider !== PROVIDER_OTHERS || otherProvider.trim().length > 0);

  const save = async () => {
    if (!stagedFiles.length) return;
    setBusy(true);
    setError('');
    try {
      // One at a time, on purpose: Drive takes each file as its own upload, and
      // a failure part-way should leave the files already saved intact rather
      // than roll the whole batch back.
      for (let i = 0; i < stagedFiles.length; i += 1) {
        const file = stagedFiles[i];
        // eslint-disable-next-line no-await-in-loop
        const { fileName, fileUrl } = await uploadDocument({
          file,
          project,
          pkg,
          submission,
          stage,
          docType: 'INC',
          version: 'IN',
          onProgress: (p) => setProgress({ ...p, index: i + 1, total: stagedFiles.length }),
        });
        // eslint-disable-next-line no-await-in-loop
        await appendRecord(
          project.id,
          pkg.id,
          submission.id,
          createIncomingRecord({
            author: currentUser,
            role,
            provider: resolveProvider(provider, otherProvider),
            channel: resolveChannel(channel, otherChannel),
            fileName,
            fileUrl,
            receivedDate,
            remark: remark.trim(),
          })
        );
      }
      // Materials arrive in batches — same sender, same channel, same day. The
      // choices made for one file are almost always right for the next, so they
      // stay put and only the file-specific parts are cleared. (Received from
      // already behaved this way; the others did not, which was just
      // inconsistent.)
      setRemark('');
      setStagedFiles([]);
      setProgress(null);
      setSavedTick(true);
      setTimeout(() => setSavedTick(false), 2500);
    } catch (err) {
      setError(err.message || 'Save failed — nothing was stored.');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const startEdit = (r) =>
    setEditing({
      id: r.id,
      // A value not on the list (an older "Site Team", or something typed
      // under Others) opens as Others with the text kept.
      provider: isFreeProvider(r) || isPresetProvider(r.provider) ? r.provider : PROVIDER_OTHERS,
      otherProvider: isFreeProvider(r) || isPresetProvider(r.provider) ? '' : r.provider || '',
      freeProvider: isFreeProvider(r),
      channel: isPresetChannel(r.channel) ? r.channel : CHANNEL_OTHERS,
      otherChannel: isPresetChannel(r.channel) ? '' : r.channel || '',
      receivedDate: r.receivedDate,
      remark: r.remark || '',
    });

  const editChannelReady =
    !editing ||
    ((editing.channel !== CHANNEL_OTHERS || editing.otherChannel.trim().length > 0) &&
      (!editing.freeProvider || editing.provider.trim().length > 0) &&
      (editing.freeProvider || editing.provider !== PROVIDER_OTHERS || editing.otherProvider.trim().length > 0));

  const saveEdit = async () => {
    await updateRecord(project.id, pkg.id, submission.id, editing.id, {
      provider: editing.freeProvider ? editing.provider.trim() : resolveProvider(editing.provider, editing.otherProvider),
      channel: resolveChannel(editing.channel, editing.otherChannel),
      receivedDate: editing.receivedDate,
      remark: editing.remark.trim(),
    });
    setEditing(null);
  };

  return (
    <GlassCard
      title="Incoming Design Materials"
      help="incomingMaterials"
      subtitle="Source material received from the client or external parties."
      icon={Inbox}
      actions={
        <div className="flex items-center gap-2">
          {items.length > 0 && (
            <button
              onClick={() => setOpen(open.size ? new Set() : new Set(items.map((r) => r.id)))}
              className="text-[11px] font-semibold text-slate-500 hover:text-brand"
            >
              {open.size ? 'Collapse all' : 'Expand all'}
            </button>
          )}
          <Badge tone="slate">
            {items.length} entr{items.length === 1 ? 'y' : 'ies'}
          </Badge>
        </div>
      }
    >
      {allowed && (
        <div className="mb-4 rounded-xl border border-white/70 bg-white/50 p-4">
          <div className="mb-4 inline-flex rounded-lg bg-slate-100 p-1" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  tab === t.id ? 'bg-white text-brand shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <t.icon className="h-3.5 w-3.5" /> {t.label}
              </button>
            ))}
          </div>
          {/* Both tabs stay mounted, so switching never loses staged work. */}
          <div hidden={tab !== 'email'}>
            <EmailIntake project={project} pkg={pkg} submission={submission} stage={stage} records={records} />
          </div>
          <div hidden={tab !== 'files'}>
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-[11rem]">
              <Select
                label="Received from"
                options={PROVIDERS}
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
              />
              {provider === PROVIDER_OTHERS ? (
                <Input
                  className="mt-2"
                  placeholder="Specify who sent it…"
                  value={otherProvider}
                  onChange={(e) => setOtherProvider(e.target.value)}
                />
              ) : (
                <CompanyHint name={companyNameFor(project, provider)} className="mt-1" />
              )}
            </div>
            <ChannelPicker
              channel={channel}
              otherChannel={otherChannel}
              onChannel={setChannel}
              onOther={setOtherChannel}
              className="min-w-[11rem]"
            />
            <Input
              label="Received date"
              type="date"
              value={receivedDate}
              onChange={(e) => setReceivedDate(e.target.value)}
            />
            <input
              ref={inputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                const picked = Array.from(e.target.files || []);
                e.target.value = '';
                // Adds to the queue rather than replacing it, so a second trip
                // to the file dialog does not silently drop the first batch.
                if (picked.length) setStagedFiles((prev) => [...prev, ...picked]);
              }}
            />
            <Button
              variant="secondary"
              className="mt-6"
              icon={UploadCloud}
              disabled={busy}
              onClick={() => inputRef.current?.click()}
            >
              {stagedFiles.length ? 'Add more files' : 'Choose file(s)'}
            </Button>
          </div>
          <Input
            label="Remark (optional)"
            className="mt-3"
            placeholder="e.g. Received via Aconex, superseding the 12 Jul markup…"
            value={remark}
            onChange={(e) => setRemark(e.target.value)}
          />

          {/* Staged, not yet saved — nothing has been written anywhere yet. */}
          {stagedFiles.length > 0 && (
            <div className="mt-3 rounded-lg border border-dashed border-brand/50 bg-brand-light/40 p-3">
              <Badge tone="amber">
                Not saved yet · {stagedFiles.length} file{stagedFiles.length === 1 ? '' : 's'}
              </Badge>
              <ul className="mt-2 space-y-1">
                {stagedFiles.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-xs font-medium text-slate-700">{f.name}</p>
                    <button
                      onClick={() => setStagedFiles((prev) => prev.filter((_, idx) => idx !== i))}
                      disabled={busy}
                      className="shrink-0 rounded p-1 text-slate-500 transition hover:text-status-red disabled:opacity-50"
                      title="Remove staged file"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
              {stagedFiles.some((f) => isMailFile(f.name)) && (
                <p className="mt-2 text-[11px] text-slate-600">
                  This is an email — the{' '}
                  <button className="font-semibold text-brand underline" onClick={() => setTab('email')}>
                    Email tab
                  </button>{' '}
                  reads its content and attachments for you. · 這是郵件，用 Email 分頁可自動讀取內容及附件。
                </p>
              )}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-end gap-3 border-t border-white/60 pt-3">
            {error && <p className="mr-auto text-xs text-status-red">{error}</p>}
            {!error && savedTick && (
              <p className="mr-auto inline-flex items-center gap-1 text-xs font-semibold text-status-green">
                <Check className="h-4 w-4" /> Saved
              </p>
            )}
            {progress ? (
              <UploadProgress progress={progress} className="mr-auto min-w-[14rem] flex-1" />
            ) : (
              !error &&
              !savedTick && (
                <p className="mr-auto text-xs text-slate-500">
                  {stagedFiles.length
                    ? `${stagedFiles.length} staged, not yet saved.`
                    : 'Choose one or more files to stage them — nothing is uploaded until you save.'}
                </p>
              )
            )}
            <Button
              icon={busy ? Loader2 : Save}
              disabled={!stagedFiles.length || busy || !uploadChannelReady}
              onClick={save}
            >
              {busy ? 'Saving…' : 'Save'}
            </Button>
          </div>
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <EmptyState icon={Inbox} title="No incoming materials recorded." />
      ) : (
        <ul className="space-y-2">
          {items.map((r, i) => {
            const owned = canChangeRecord(role, currentUser, r);
            const isEditing = editing?.id === r.id;
            return (
              <li key={r.id} className="rounded-lg bg-white/70 px-3 py-2.5">
                {isEditing ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-2">
                      {editing.freeProvider ? (
                        <Input
                          className="min-w-[16rem]"
                          placeholder="Company / department"
                          value={editing.provider}
                          onChange={(e) => setEditing({ ...editing, provider: e.target.value })}
                        />
                      ) : (
                        <div className="min-w-[10rem]">
                          <Select
                            options={PROVIDERS}
                            value={editing.provider}
                            onChange={(e) => setEditing({ ...editing, provider: e.target.value })}
                          />
                          {editing.provider === PROVIDER_OTHERS ? (
                            <Input
                              className="mt-2"
                              placeholder="Specify who sent it…"
                              value={editing.otherProvider}
                              onChange={(e) => setEditing({ ...editing, otherProvider: e.target.value })}
                            />
                          ) : (
                            <CompanyHint name={companyNameFor(project, editing.provider)} className="mt-1" />
                          )}
                        </div>
                      )}
                      <ChannelPicker
                        channel={editing.channel}
                        otherChannel={editing.otherChannel}
                        onChannel={(v) => setEditing({ ...editing, channel: v })}
                        onOther={(v) => setEditing({ ...editing, otherChannel: v })}
                        className="min-w-[10rem]"
                      />
                      <Input
                        type="date"
                        value={editing.receivedDate}
                        onChange={(e) => setEditing({ ...editing, receivedDate: e.target.value })}
                      />
                    </div>
                    <TextArea
                      rows={editing.freeProvider ? 7 : 2}
                      placeholder="Remark (optional)"
                      value={editing.remark}
                      onChange={(e) => setEditing({ ...editing, remark: e.target.value })}
                    />
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                        Cancel
                      </Button>
                      <Button size="sm" icon={Save} disabled={!editChannelReady} onClick={saveEdit}>
                        Save
                      </Button>
                    </div>
                  </div>
                ) : (
                  <IncomingEntry
                    r={r}
                    no={items.length - i}
                    project={project}
                    open={open.has(r.id)}
                    onToggle={() => toggle(r.id)}
                    actions={
                      owned && (
                        <RecordActions
                          confirmMessage={mailDeleteMessage(r)}
                          onEdit={() => startEdit(r)}
                          onDelete={() => deleteRecord(project.id, pkg.id, submission.id, r.id)}
                        />
                      )
                    }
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

/**
 * Deleting an email deletes the attachments saved with it (SCL, 2026-12-20).
 * Say so, with the count, before it happens. Anything else keeps the
 * standard wording.
 */
function mailDeleteMessage(r) {
  const n = r.attachments?.length || 0;
  if (!r.mail || !n) return undefined;
  return `Deleting this email also deletes its ${n} attachment${n === 1 ? '' : 's'} — from the database and Nextcloud. This is permanent and cannot be undone.\n\n刪除此郵件會一併永久刪除其 ${n} 個附件，無法復原。`;
}

const fmtSize = (n) =>
  !n ? '' : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

/**
 * One incoming entry, folded to a single line until opened (SCL, 2026-12-20).
 * An email shows its subject as the line; opened, it shows the remark and,
 * folded once more, the attachments saved with it.
 */
function IncomingEntry({ r, no, project, open, onToggle, actions }) {
  const [showFiles, setShowFiles] = useState(false);
  const files = r.attachments || [];
  const title = r.mail?.subject || r.fileName;

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <button onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={open}>
          <ChevronRight className={`h-4 w-4 shrink-0 text-slate-400 transition ${open ? 'rotate-90' : ''}`} />
          <span className="shrink-0 text-xs font-bold tabular-nums text-slate-500">#{String(no).padStart(2, '0')}</span>
          <Badge tone="blue" className="max-w-[16rem] shrink-0 truncate">
            {r.provider}
          </Badge>
          {r.channel && (
            <Badge tone="slate" className="shrink-0">
              via {r.channel}
            </Badge>
          )}
          <span className="min-w-0 truncate text-xs font-medium text-slate-700">{title}</span>
          {files.length > 0 && (
            <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-slate-500">
              <Paperclip className="h-3.5 w-3.5" />
              {files.length}
            </span>
          )}
          <span className="ml-auto shrink-0 pl-2 text-[11px] tabular-nums text-slate-500">{r.receivedDate}</span>
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <FileActions fileUrl={r.fileUrl} fileName={r.fileName} />
          {actions}
        </div>
      </div>

      {open && (
        <div className="ml-6 mt-2 border-l-2 border-slate-200 pl-3">
          {r.mail && <p className="text-[11px] text-slate-500">{r.fileName}</p>}
          <CompanyHint name={companyNameFor(project, r.provider)} />
          {r.remark && <p className="mt-1 whitespace-pre-line text-xs text-slate-600">{r.remark}</p>}

          {files.length > 0 && (
            <div className="mt-2">
              <button
                onClick={() => setShowFiles((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-brand"
                aria-expanded={showFiles}
              >
                <ChevronRight className={`h-3.5 w-3.5 transition ${showFiles ? 'rotate-90' : ''}`} />
                <Paperclip className="h-3.5 w-3.5" />
                {files.length} attachment{files.length === 1 ? '' : 's'} · {files.length} 個附件
              </button>
              {showFiles && (
                <ul className="mt-1 space-y-0.5">
                  {files.map((a) => (
                    <li
                      key={a.fileUrl}
                      className="flex items-center justify-between gap-2 rounded-md px-2 py-0.5 hover:bg-white"
                    >
                      <span className="min-w-0 truncate text-xs text-slate-700" title={a.fileName}>
                        {a.originalName || a.fileName}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        <span className="text-[11px] tabular-nums text-slate-400">{fmtSize(a.size)}</span>
                        <FileActions fileUrl={a.fileUrl} fileName={a.fileName} saveAs={a.originalName} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <p className="mt-1.5 text-[11px] text-slate-500">
            Received {r.receivedDate} · logged by {r.author}
            {r.editedAt && ' · (edited)'}
          </p>
        </div>
      )}
    </div>
  );
}
