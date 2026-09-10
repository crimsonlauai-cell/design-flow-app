import { useRef, useState } from 'react';
import { Inbox, UploadCloud, Download, Loader2, Save, X, Check } from 'lucide-react';
import { RECORD_TYPES, createIncomingRecord } from '../models/schema';
import { useStore } from '../store/useStore';
import { uploadDocument, downloadDocument } from '../lib/upload';
import { can, ACTIONS, ownsRecord } from '../lib/permissions';
import { Badge, Button, CompanyHint, EmptyState, GlassCard, Input, Select, TextArea } from './ui';
import RecordActions from './RecordActions';
import ChannelPicker, { CHANNELS, CHANNEL_OTHERS, isPresetChannel, resolveChannel } from './ChannelPicker';
import { companyNameFor } from '../lib/companyLookup';
import { todayISO } from '../lib/dates';
import UploadProgress from './UploadProgress';

// ---------------------------------------------------------------------------
// Incoming design materials (Stage 1 entry point). Not a Submission, so the
// dual-window rule does not apply here — this is raw material received from an
// external party, tracked for provenance, channel, date, and an optional remark.
//
// Choosing a file only stages it; nothing reaches Drive or the record stream
// until Save.
// ---------------------------------------------------------------------------

const PROVIDERS = ['Client', 'Consultant', 'Main Contractor', 'Site Team'];

export default function IncomingMaterials({ project, pkg, submission, stage, records = [] }) {
  const role = useStore((s) => s.role);
  const currentUser = useStore((s) => s.currentUser);
  const appendRecord = useStore((s) => s.appendRecord);
  const updateRecord = useStore((s) => s.updateRecord);
  const flagRecord = useStore((s) => s.flagRecord);

  const inputRef = useRef(null);
  const [provider, setProvider] = useState(PROVIDERS[0]);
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

  const items = records.filter((r) => r.type === RECORD_TYPES.INCOMING);
  const allowed = can(role, ACTIONS.UPLOAD, { stage });

  const uploadChannelReady = channel !== CHANNEL_OTHERS || otherChannel.trim().length > 0;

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
            provider,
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
      provider: r.provider,
      channel: isPresetChannel(r.channel) ? r.channel : CHANNEL_OTHERS,
      otherChannel: isPresetChannel(r.channel) ? '' : r.channel || '',
      receivedDate: r.receivedDate,
      remark: r.remark || '',
    });

  const editChannelReady = !editing || editing.channel !== CHANNEL_OTHERS || editing.otherChannel.trim().length > 0;

  const saveEdit = async () => {
    await updateRecord(project.id, pkg.id, submission.id, editing.id, {
      provider: editing.provider,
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
      actions={<Badge tone="slate">{items.length} file{items.length === 1 ? '' : 's'}</Badge>}
    >
      {allowed && (
        <div className="mb-4 rounded-xl border border-white/70 bg-white/50 p-4">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-[11rem]">
              <Select
                label="Received from"
                options={PROVIDERS}
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
              />
              <CompanyHint name={companyNameFor(project, provider)} className="mt-1" />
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
      )}

      {items.length === 0 ? (
        <EmptyState icon={Inbox} title="No incoming materials recorded." />
      ) : (
        <ul className="space-y-2">
          {items.map((r, i) => {
            const owned = ownsRecord(role, currentUser, r);
            const isEditing = editing?.id === r.id;
            return (
              <li key={r.id} className="rounded-lg bg-white/70 px-3 py-2.5">
                {isEditing ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-2">
                      <div className="min-w-[10rem]">
                        <Select
                          options={PROVIDERS}
                          value={editing.provider}
                          onChange={(e) => setEditing({ ...editing, provider: e.target.value })}
                        />
                        <CompanyHint name={companyNameFor(project, editing.provider)} className="mt-1" />
                      </div>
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
                      rows={2}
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
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span className="mt-0.5 shrink-0 text-xs font-bold tabular-nums text-slate-500">
                        #{String(items.length - i).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone="blue">{r.provider}</Badge>
                          {r.channel && <Badge tone="slate">via {r.channel}</Badge>}
                          <span className="truncate text-xs font-medium text-slate-700">{r.fileName}</span>
                        </div>
                        <CompanyHint name={companyNameFor(project, r.provider)} className="mt-0.5" />
                        {r.remark && <p className="mt-1 text-xs text-slate-600">{r.remark}</p>}
                        <p className="mt-1 text-[11px] text-slate-500">
                          Received {r.receivedDate} · logged by {r.author}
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
                          onEdit={() => startEdit(r)}
                          onDelete={() => flagRecord(project.id, pkg.id, submission.id, r.id)}
                        />
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </GlassCard>
  );
}
