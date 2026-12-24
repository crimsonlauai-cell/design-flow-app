import { useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Loader2, Mail, Paperclip, RefreshCw, Sparkles, UploadCloud, X } from 'lucide-react';
import { parseMailFile, attachmentToFile, isMailFile } from '../lib/mailParse';
import { mailMeta } from '../models/schema';
import { headerOnlyContent, modelAvailable, readAttachments, summariseMailForThread } from '../lib/mailComment';
import { Badge, Button } from './ui';

// ---------------------------------------------------------------------------
// The Email tab of a comment or reply form (SCL, 2026-12-23). One mail in;
// out comes what the form needs — a summary for the text box, who it is from,
// and the files to attach (the mail itself plus the attachments kept). The
// form shows and saves them as usual: nothing is uploaded or recorded here.
// ---------------------------------------------------------------------------

const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * @param {'comment'|'reply'} mode
 * @param {string[]} choices      the form's source / authority / department list
 * @param {string} choiceKind     'source' | 'authority' | 'department'
 * @param {Array} records         this submission's records, for the duplicate check
 * @param {(r) => void} onResult  { content, choice, otherName, confident, mail }
 * @param {(files: File[]) => void} onFiles   the files to attach, whenever the ticks change
 * @param {(blocked: boolean) => void} onBlocked  true while a duplicate mail is not yet overridden
 */
export default function MailToThread({ mode, choices, choiceKind, project, records = [], onResult, onFiles, onBlocked, disabled }) {
  const inputRef = useRef(null);
  const [state, setState] = useState(null); // { file, mail, atts, status, progress, aiNote, duplicate }
  const [showDropped, setShowDropped] = useState(false);
  const [keepDuplicate, setKeepDuplicate] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const filesFor = (file, atts, dupe, keepDupe) =>
    dupe && !keepDupe ? [] : [file, ...atts.filter((a) => a.keep).map(attachmentToFile)];

  const analyse = async (file, mail, atts) => {
    const kept = atts.filter((a) => a.keep);
    const haveModel = await modelAvailable();
    setState((s) => ({ ...s, status: 'reading', aiNote: '' }));
    try {
      const readings = await readAttachments(kept, {
        vision: haveModel,
        onProgress: (p) => setState((s) => ({ ...s, progress: p })),
      });
      if (!haveModel) throw new Error('AI is not available right now');
      setState((s) => ({ ...s, progress: 'Summarising…', readings }));
      const r = await summariseMailForThread(mail, readings, { mode, choices, choiceKind, project });
      onResult({ ...r, mail: mailMeta(mail) });
      setState((s) => ({ ...s, status: 'done', progress: '', readings }));
    } catch (err) {
      onResult({ content: headerOnlyContent(mail, mode), choice: '', otherName: '', confident: false, mail: mailMeta(mail) });
      setState((s) => ({
        ...s,
        status: 'done',
        progress: '',
        aiNote: `${err.message || 'The AI could not read this mail'} — fill in the summary yourself. · AI 未能讀取，請自行填寫摘要。`,
      }));
    }
  };

  const take = async (file) => {
    if (!isMailFile(file?.name)) return;
    setShowDropped(false);
    setKeepDuplicate(false);
    setState({ file, status: 'opening', progress: 'Opening the email…' });
    let mail;
    try {
      mail = await parseMailFile(file);
    } catch (err) {
      setState({ file, status: 'error', error: err.message });
      onFiles([]);
      return;
    }
    const atts = mail.attachments.map((a) => ({ ...a, keep: !a.excludeReason }));
    // Logged already on this submission (a comment or reply from the same mail)?
    const duplicate = mail.messageId
      ? records.find((r) => r.mail?.messageId && r.mail.messageId === mail.messageId) || null
      : null;
    setState({ file, mail, atts, status: 'reading', progress: 'Reading…', duplicate });
    onFiles(filesFor(file, atts, duplicate, false));
    // Already logged: not saved unless the user says so (agreed 2026-12-23).
    onBlocked?.(!!duplicate);
    await analyse(file, mail, atts);
  };

  const setKeep = (id, keep) =>
    setState((s) => {
      const atts = s.atts.map((a) => (a.id === id ? { ...a, keep } : a));
      onFiles(filesFor(s.file, atts, s.duplicate, keepDuplicate));
      return { ...s, atts };
    });

  const clear = () => {
    setState(null);
    onFiles([]);
    onResult(null);
    onBlocked?.(false);
  };

  const busy = state && ['opening', 'reading'].includes(state.status);

  if (!state) {
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (!disabled) take(e.dataTransfer.files?.[0]);
        }}
        className={`mb-3 flex flex-col items-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-5 text-center ${
          dragOver ? 'border-brand bg-brand-light/60' : 'border-slate-300 bg-white/40'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".msg,.eml"
          className="hidden"
          onChange={(e) => {
            take(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <Mail className="h-6 w-6 text-brand" />
        <p className="text-sm font-semibold text-slate-700">
          Drop ONE Outlook .msg or .eml — it becomes {mode === 'reply' ? 'this reply' : 'this comment'}
        </p>
        <p className="text-[11px] text-slate-500">
          The AI reads the mail and its attachments, then fills in the form below for you to check. · AI
          會讀取郵件及附件，再填入下方表格供核對。
        </p>
        <Button size="sm" variant="secondary" icon={UploadCloud} disabled={disabled} onClick={() => inputRef.current?.click()}>
          Choose email
        </Button>
      </div>
    );
  }

  const { mail, atts = [], duplicate } = state;
  const auto = atts.filter((a) => a.excludeReason && !a.keep);
  const visible = atts.filter((a) => !a.excludeReason || a.keep);

  return (
    <div className="mb-3 rounded-xl border border-brand/40 bg-white/70 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-800">{mail?.subject || state.file.name}</p>
          <p className="truncate text-[11px] text-slate-500">
            {state.file.name}
            {mail?.from?.email && ` · from ${mail.from.name || ''} <${mail.from.email}>`}
          </p>
        </div>
        <button
          onClick={clear}
          disabled={busy || disabled}
          className="rounded p-1 text-slate-500 hover:text-status-red disabled:opacity-40"
          title="Remove this email"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {busy && (
        <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-slate-600">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" /> {state.progress || 'Reading…'}
        </p>
      )}
      {state.status === 'error' && <p className="mt-2 text-xs text-status-red">{state.error}</p>}

      {duplicate && state.status === 'done' && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-red-100/70 px-2.5 py-1.5 text-xs text-red-800">
          <span className="inline-flex items-center gap-1">
            <AlertTriangle className="h-3.5 w-3.5" />
            This email is already on this submission ({duplicate.type}, {new Date(duplicate.timestamp).toLocaleDateString('en-GB')} by{' '}
            {duplicate.author}) — it will not be saved again. · 此郵件已記錄，預設不再儲存。
          </span>
          <label className="inline-flex items-center gap-1 font-semibold">
            <input
              type="checkbox"
              checked={keepDuplicate}
              onChange={(e) => {
                setKeepDuplicate(e.target.checked);
                onFiles(filesFor(state.file, atts, duplicate, e.target.checked));
                onBlocked?.(!e.target.checked);
              }}
            />
            Save anyway · 仍然儲存
          </label>
        </div>
      )}

      {state.status === 'done' &&
        (state.aiNote ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-100/80 px-2.5 py-1.5 text-xs text-amber-800">
            <span className="inline-flex items-center gap-1">
              <AlertTriangle className="h-3.5 w-3.5" /> {state.aiNote}
            </span>
            <Button size="sm" variant="secondary" icon={RefreshCw} onClick={() => analyse(state.file, mail, atts)}>
              Retry AI
            </Button>
          </div>
        ) : (
          <p className="mt-2 inline-flex items-center gap-1 text-[11px] text-slate-500">
            <Sparkles className="h-3.5 w-3.5 text-brand" /> Filled in below by AI — check before saving. · 已由 AI
            填入下方，儲存前請核對。
          </p>
        ))}
      {state.status === 'done' && !mail.text && (
        <p className="mt-1.5 text-xs text-amber-800">
          No body text could be read from this email, so only its attachments were used. · 讀取不到郵件正文，摘要只根據附件。
        </p>
      )}

      {(state.readings || []).some((r) => r.how !== 'text') && (
        <ul className="mt-1.5 space-y-0.5 text-[11px] text-slate-500">
          {state.readings
            .filter((r) => r.how !== 'text')
            .map((r) => (
              <li key={r.name}>
                {r.how === 'vision' ? '👁 Looked at by AI' : '⚠ Not read'}: {r.name}
                {r.note ? ` — ${r.note}` : ''}
              </li>
            ))}
        </ul>
      )}

      {mail && (
        <div className="mt-2">
          <p className="mb-1 inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
            <Paperclip className="h-3.5 w-3.5" /> Will be attached: the email + {atts.filter((a) => a.keep).length} of{' '}
            {atts.length} attachment{atts.length === 1 ? '' : 's'}
          </p>
          <ul className="space-y-1">
            {visible.map((a) => (
              <Row key={a.id} a={a} onKeep={setKeep} disabled={busy || disabled} />
            ))}
          </ul>
          {auto.length > 0 && (
            <div className="mt-1">
              <button
                onClick={() => setShowDropped((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-brand"
              >
                {showDropped ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                Left out automatically: {auto.length} signature / logo picture{auto.length === 1 ? '' : 's'} · 已自動剔除{' '}
                {auto.length} 個簽名／標誌圖片
              </button>
              {showDropped && (
                <ul className="mt-1 space-y-1 border-l-2 border-slate-200 pl-2">
                  {auto.map((a) => (
                    <Row key={a.id} a={a} onKeep={setKeep} disabled={busy || disabled} reason />
                  ))}
                </ul>
              )}
            </div>
          )}
          <p className="mt-1 text-[11px] text-slate-500">
            Changing the ticks does not re-read the mail — press Retry or edit the text. · 更改剔選不會重新讀取。
          </p>
        </div>
      )}
    </div>
  );
}

function Row({ a, onKeep, disabled, reason }) {
  return (
    <li className="flex items-center gap-2 text-xs">
      <input type="checkbox" checked={a.keep} disabled={disabled} onChange={(e) => onKeep(a.id, e.target.checked)} />
      <span className={`min-w-0 truncate ${a.keep ? 'text-slate-700' : 'text-slate-400 line-through'}`}>{a.name}</span>
      <span className="shrink-0 tabular-nums text-slate-400">{fmtSize(a.size)}</span>
      {a.isMail && <Badge tone="blue">email</Badge>}
      {reason && a.excludeReason && <span className="truncate text-[11px] text-slate-400">— {a.excludeReason}</span>}
    </li>
  );
}
