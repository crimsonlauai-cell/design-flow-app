import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  Mail,
  Paperclip,
  RefreshCw,
  Save,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import { RECORD_TYPES, createIncomingRecord, mailMeta } from '../models/schema';
import { useStore } from '../store/useStore';
import { uploadDocument } from '../lib/upload';
import { parseMailFile, attachmentToFile, isMailFile } from '../lib/mailParse';
import { analyseMail, headerOnlyReading, modelAvailable } from '../lib/mailAnalyse';
import { Badge, Button, Input, TextArea } from './ui';
import UploadProgress from './UploadProgress';

// ---------------------------------------------------------------------------
// The Email tab of Incoming Design Materials (SCL, 2026-12-20).
//
// Drop in .msg / .eml files. Each is opened in the browser, its body read by
// IT's Qwen, and shown as a card the user checks: the company it came from, the
// date, an English + Chinese remark, and which attachments to keep. Signature
// pictures and logos are unticked already.
//
// Nothing is uploaded or recorded until Save. On Save each mail becomes ONE
// incoming entry with one remark; the kept attachments are stored on that
// entry and shown folded beneath it (SCL, 2026-12-20 — an entry per
// attachment, each with its own remark, read as clutter).
// ---------------------------------------------------------------------------

const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

let cardSeq = 0;

export default function EmailIntake({ project, pkg, submission, stage, records = [] }) {
  const role = useStore((s) => s.role);
  const currentUser = useStore((s) => s.currentUser);
  const appendRecord = useStore((s) => s.appendRecord);
  const deleteFile = useStore((s) => s.deleteFile);

  const inputRef = useRef(null);
  const [cards, setCards] = useState([]);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  const [savedTick, setSavedTick] = useState(false);
  const [notMail, setNotMail] = useState([]);

  const patch = (key, p) => setCards((prev) => prev.map((c) => (c.key === key ? { ...c, ...(typeof p === 'function' ? p(c) : p) } : c)));

  // Mails already logged in THIS submission, by Message-ID. Other submissions
  // are not checked: one mail can genuinely concern two packages.
  const logged = new Map(
    records
      .filter((r) => r.type === RECORD_TYPES.INCOMING && r.mail?.messageId)
      .map((r) => [r.mail.messageId, r])
  );

  const addFiles = (files) => {
    const list = Array.from(files || []);
    const mails = list.filter((f) => isMailFile(f.name));
    setNotMail(list.filter((f) => !isMailFile(f.name)).map((f) => f.name));
    if (!mails.length) return;
    setError('');
    setCards((prev) => [
      ...prev,
      ...mails.map((file) => {
        cardSeq += 1;
        return { key: `mail-${cardSeq}`, file, status: 'queued', attachments: [] };
      }),
    ]);
  };

  // ----- reading: one mail at a time, so Qwen is never hit by ten at once ---

  const started = useRef(new Set()); // guards against reading one card twice
  const read = async (card) => {
    if (started.current.has(card.key)) return;
    started.current.add(card.key);
    patch(card.key, { status: 'opening', error: '' });
    let mail;
    try {
      mail = await parseMailFile(card.file);
    } catch (err) {
      patch(card.key, { status: 'error', error: err.message });
      return;
    }
    const attachments = mail.attachments.map((a) => ({ ...a, keep: !a.excludeReason }));
    patch(card.key, {
      status: 'reading',
      mail,
      attachments,
      receivedDate: mail.receivedDate,
      duplicateOf: mail.messageId ? logged.get(mail.messageId) || null : null,
      keepDuplicate: false,
    });
    await runAi(card.key, mail, attachments);
  };

  const runAi = async (key, mail, attachments) => {
    patch(key, { status: 'reading' });
    const keptNames = attachments.filter((a) => a.keep).map((a) => a.name);
    let reading;
    let aiNote = '';
    if (!(await modelAvailable())) {
      reading = headerOnlyReading(mail);
      aiNote = 'AI is not available right now — fill in the summary yourself. · AI 暫時不可用，摘要需自行填寫。';
    } else {
      try {
        reading = await analyseMail(mail, keptNames);
      } catch (err) {
        reading = headerOnlyReading(mail);
        aiNote = `The AI could not read this mail (${err.message}). · AI 未能讀取此郵件，摘要需自行填寫。`;
      }
    }
    if (!aiNote && !mail.text) aiNote = 'No body text could be read from this email — write the summary yourself. · 讀取不到郵件正文，請自行填寫摘要。';
    patch(key, {
      status: 'ready',
      receivedFrom: reading.receivedFrom,
      suggestedFrom: reading.suggestedFrom || '',
      remark: reading.remark,
      aiUsed: reading.ai,
      aiNote,
    });
  };

  useEffect(() => {
    if (cards.some((c) => c.status === 'opening' || c.status === 'reading')) return;
    const next = cards.find((c) => c.status === 'queued');
    if (next) read(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards]);

  // Two copies of one mail dropped in the same batch: the second is a duplicate too.
  const batchDuplicate = (card) =>
    card.mail?.messageId &&
    cards.find((c) => c !== card && c.mail?.messageId === card.mail.messageId && cards.indexOf(c) < cards.indexOf(card));

  const willSave = (c) => c.status === 'ready' && (!(c.duplicateOf || batchDuplicate(c)) || c.keepDuplicate);
  const toSave = cards.filter(willSave);
  const stillReading = cards.some((c) => ['queued', 'opening', 'reading'].includes(c.status));
  const missing = toSave.filter((c) => !String(c.receivedFrom || '').trim() || !c.receivedDate);
  const canSave = toSave.length > 0 && !stillReading && missing.length === 0 && !busy;

  // ----- saving ---------------------------------------------------------------

  const save = async () => {
    setBusy(true);
    setError('');
    const total = toSave.reduce((n, c) => n + 1 + c.attachments.filter((a) => a.keep).length, 0);
    let index = 0;
    try {
      for (const card of toSave) {
        const kept = card.attachments.filter((a) => a.keep);
        const provider = card.receivedFrom.trim();
        const uploaded = []; // fileUrls of this card, removed again if the card fails
        try {
          const put = async (file) => {
            index += 1;
            const res = await uploadDocument({
              file,
              project,
              pkg,
              submission,
              stage,
              docType: 'INC',
              version: 'IN',
              onProgress: (p) => setProgress({ ...p, index, total }),
            });
            uploaded.push(res.fileUrl);
            return res;
          };

          const mailFile = await put(card.file);
          const attachments = [];
          for (const a of kept) {
            // eslint-disable-next-line no-await-in-loop
            const up = await put(attachmentToFile(a));
            // The stored file is renamed to the house convention; the name
            // the sender gave it is what the list shows.
            attachments.push({ fileName: up.fileName, fileUrl: up.fileUrl, originalName: a.name, size: a.size });
          }
          // One mail, one entry, one remark — its files folded inside it.
          await appendRecord(
            project.id,
            pkg.id,
            submission.id,
            createIncomingRecord({
              author: currentUser,
              role,
              provider,
              channel: 'Email',
              fileName: mailFile.fileName,
              fileUrl: mailFile.fileUrl,
              receivedDate: card.receivedDate,
              remark: card.remark.trim(),
              mail: mailMeta(card.mail),
              attachments,
            })
          );
        } catch (err) {
          // Take back what this card had already put in Nextcloud, so a failed
          // mail leaves no trace and can simply be saved again.
          await Promise.all(uploaded.map((u) => deleteFile(u).catch(() => {})));
          throw new Error(`${card.file.name}: ${err.message || 'save failed'} — this mail was not saved.`);
        }
        setCards((prev) => prev.filter((c) => c.key !== card.key));
      }
      // Duplicates that were left out are done with too.
      setCards((prev) => prev.filter((c) => c.status !== 'ready' || willSave(c)));
      setSavedTick(true);
      setTimeout(() => setSavedTick(false), 2500);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  // ----- render ---------------------------------------------------------------

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".msg,.eml"
        className="hidden"
        onChange={(e) => {
          addFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (!busy) addFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${
          dragOver ? 'border-brand bg-brand-light/60' : 'border-slate-300 bg-white/40'
        }`}
      >
        <Mail className="h-7 w-7 text-brand" />
        <p className="text-sm font-semibold text-slate-700">Drop Outlook .msg or .eml files here</p>
        <p className="text-xs text-slate-500">
          Drag the mail out of Outlook onto your desktop first, then drop it here. · 先由 Outlook 拖到桌面，再拖入此處。
        </p>
        <Button variant="secondary" size="sm" icon={UploadCloud} disabled={busy} onClick={() => inputRef.current?.click()}>
          Choose email(s)
        </Button>
      </div>
      {notMail.length > 0 && (
        <p className="mt-2 text-xs text-amber-700">
          Not an email, left out: {notMail.join(', ')} — use the Files tab for these.
        </p>
      )}

      <div className="mt-3 space-y-3">
        {cards.map((card) => (
          <MailCard
            key={card.key}
            card={card}
            busy={busy}
            duplicate={card.duplicateOf || (batchDuplicate(card) ? { batch: true } : null)}
            onChange={(p) => patch(card.key, p)}
            onRemove={() => setCards((prev) => prev.filter((c) => c.key !== card.key))}
            onRetry={() => runAi(card.key, card.mail, card.attachments)}
          />
        ))}
      </div>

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
              {!cards.length
                ? 'Nothing is uploaded until you save.'
                : stillReading
                  ? 'Reading the emails…'
                  : missing.length
                    ? `Fill in "Received from" on ${missing.length} email${missing.length === 1 ? '' : 's'} before saving.`
                    : `${toSave.length} email${toSave.length === 1 ? '' : 's'} ready, not yet saved.`}
            </p>
          )
        )}
        <Button icon={busy ? Loader2 : Save} disabled={!canSave} onClick={save}>
          {busy ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </div>
  );
}

function MailCard({ card, busy, duplicate, onChange, onRemove, onRetry }) {
  const [showDropped, setShowDropped] = useState(false);
  const { mail, status } = card;
  const reading = ['queued', 'opening', 'reading'].includes(status);
  const kept = card.attachments.filter((a) => a.keep);
  // An auto-dropped picture the user ticks back moves up into the main list.
  const autoDropped = card.attachments.filter((a) => a.excludeReason && !a.keep);
  const visible = card.attachments.filter((a) => !a.excludeReason || a.keep);
  const left = duplicate && !card.keepDuplicate;
  const needFrom = status === 'ready' && !left && !String(card.receivedFrom || '').trim();

  const setKeep = (id, keep) =>
    onChange((c) => ({ attachments: c.attachments.map((a) => (a.id === id ? { ...a, keep } : a)) }));

  return (
    <div
      className={`rounded-xl border p-3 ${
        left ? 'border-red-200 bg-red-50/60 opacity-80' : 'border-brand/40 bg-white/70'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-800">{mail?.subject || card.file.name}</p>
          <p className="truncate text-[11px] text-slate-500">
            {card.file.name}
            {mail?.from?.email && ` · from ${mail.from.name || ''} <${mail.from.email}>`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {status === 'ready' && <Badge tone="amber">Not saved yet</Badge>}
          <button
            onClick={onRemove}
            disabled={busy || reading}
            className="rounded p-1 text-slate-500 transition hover:text-status-red disabled:opacity-40"
            title="Remove this email"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {reading && (
        <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-slate-600">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" />
          {status === 'queued' ? 'Waiting…' : status === 'opening' ? 'Opening the email…' : 'AI is reading the email…'}
        </p>
      )}
      {status === 'error' && <p className="mt-2 text-xs text-status-red">{card.error}</p>}

      {duplicate && status === 'ready' && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-red-100/70 px-2.5 py-1.5 text-xs text-red-800">
          <span className="inline-flex items-center gap-1">
            <AlertTriangle className="h-3.5 w-3.5" />
            {duplicate.batch
              ? 'The same email is already in this batch — it will be left out.'
              : `This email was already logged on ${duplicate.receivedDate} by ${duplicate.author} — it will be left out.`}
          </span>
          <label className="inline-flex items-center gap-1 font-semibold">
            <input
              type="checkbox"
              checked={!!card.keepDuplicate}
              onChange={(e) => onChange({ keepDuplicate: e.target.checked })}
            />
            Save it anyway
          </label>
        </div>
      )}

      {status === 'ready' && !left && (
        <div className="mt-3 space-y-3">
          {card.aiNote ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-100/80 px-2.5 py-1.5 text-xs text-amber-800">
              <span className="inline-flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5" /> {card.aiNote}
              </span>
              <Button size="sm" variant="secondary" icon={RefreshCw} disabled={busy} onClick={onRetry}>
                Retry AI
              </Button>
            </div>
          ) : (
            <p className="inline-flex items-center gap-1 text-[11px] text-slate-500">
              <Sparkles className="h-3.5 w-3.5 text-brand" /> Filled in by AI — check before saving. · 由 AI 填寫，儲存前請核對。
            </p>
          )}

          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-[16rem] flex-1">
              <Input
                label="Received from (company / department)"
                placeholder="e.g. Arcadis Hong Kong Limited"
                value={card.receivedFrom || ''}
                onChange={(e) => onChange({ receivedFrom: e.target.value })}
                className={needFrom ? '[&_input]:border-amber-400 [&_input]:bg-amber-50' : ''}
              />
              {needFrom && (
                <p className="mt-1 text-[11px] text-amber-700">
                  The AI could not tell who sent this — please fill it in.
                  {card.suggestedFrom && (
                    <>
                      {' '}
                      Its guess:{' '}
                      <button
                        className="font-semibold underline"
                        onClick={() => onChange({ receivedFrom: card.suggestedFrom })}
                      >
                        {card.suggestedFrom}
                      </button>
                    </>
                  )}
                </p>
              )}
            </div>
            <div>
              <Input
                label="Received date"
                type="date"
                value={card.receivedDate || ''}
                onChange={(e) => onChange({ receivedDate: e.target.value })}
              />
            </div>
            <div className="pt-6">
              <Badge tone="slate">via Email</Badge>
            </div>
          </div>

          <TextArea
            label="Remark"
            rows={8}
            value={card.remark || ''}
            onChange={(e) => onChange({ remark: e.target.value })}
            className="[&_textarea]:font-mono [&_textarea]:text-xs"
          />

          <div>
            <p className="mb-1 inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
              <Paperclip className="h-3.5 w-3.5" /> Attachments to save · {kept.length} of {card.attachments.length}
            </p>
            {visible.length === 0 && <p className="text-xs text-slate-500">No attachments.</p>}
            <ul className="space-y-1">
              {visible.map((a) => (
                <AttachmentRow key={a.id} a={a} onKeep={setKeep} disabled={busy} />
              ))}
            </ul>
            {autoDropped.length > 0 && (
              <div className="mt-1.5">
                <button
                  onClick={() => setShowDropped((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-brand"
                >
                  {showDropped ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                  Left out automatically: {autoDropped.length} signature / logo picture
                  {autoDropped.length === 1 ? '' : 's'} · 已自動剔除 {autoDropped.length} 個簽名／標誌圖片
                </button>
                {showDropped && (
                  <ul className="mt-1 space-y-1 border-l-2 border-slate-200 pl-2">
                    {autoDropped.map((a) => (
                      <AttachmentRow key={a.id} a={a} onKeep={setKeep} disabled={busy} showReason />
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function AttachmentRow({ a, onKeep, disabled, showReason }) {
  return (
    <li className="flex items-center gap-2 text-xs">
      <input type="checkbox" checked={a.keep} disabled={disabled} onChange={(e) => onKeep(a.id, e.target.checked)} />
      <span className={`min-w-0 truncate ${a.keep ? 'text-slate-700' : 'text-slate-400 line-through'}`}>{a.name}</span>
      <span className="shrink-0 tabular-nums text-slate-400">{fmtSize(a.size)}</span>
      {a.isMail && <Badge tone="blue">email</Badge>}
      {showReason && a.excludeReason && <span className="truncate text-[11px] text-slate-400">— {a.excludeReason}</span>}
    </li>
  );
}
