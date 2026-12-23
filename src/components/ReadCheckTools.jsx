import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, Loader2, Play, Sparkles, Table2 } from 'lucide-react';
import { Button, Modal } from './ui';
import { extractPage, loadDrawingSet } from '../lib/drawingSplit';

// ---------------------------------------------------------------------------
// Tools for checking what the AI read off a drawing set, inside the register
// dialogs (SCL, 2026-12-23):
//
//   • RegisterPeek — the register as it is now, read-only, opened on top of
//     the dialog, so the reading can be compared with what was recorded before.
//   • PagePreview  — one page of the set being read, in the browser's own PDF
//     viewer (zoomable), stepping through the rows, so a wrong drawing number
//     or title is caught before Save.
//
// Both are temporary: closing them returns to the dialog exactly as it was,
// and nothing is uploaded or saved.
// ---------------------------------------------------------------------------

const cell = 'border border-slate-300 px-1.5 py-1';

/** A button that opens RegisterPeek. */
export function RegisterPeekButton({ onClick, label = 'View current register' }) {
  return (
    <Button size="sm" variant="secondary" icon={Table2} onClick={onClick}>
      {label}
    </Button>
  );
}

/**
 * The register sheet as saved, read-only.
 * @param {object} sheet          { issues, rows } — Outgoing or Approval, same shape
 * @param {string} [markIssueId]  the issue this dialog would overwrite, shaded
 * @param {string[]} [readNos]    drawing numbers in the current reading, shaded
 */
export function RegisterPeek({ open, onClose, title, sheet, markIssueId, readNos = [] }) {
  const issues = sheet?.issues || [];
  const rows = sheet?.rows || [];
  const reading = new Set(readNos.map((n) => String(n).replace(/\s+/g, '').toUpperCase()));
  // Sized to the sheet (SCL, 2026-12-23): a register with two issues left
  // most of a 6xl dialog empty. The table then fills whatever width it gets.
  const width = issues.length <= 3 ? 'max-w-3xl' : issues.length <= 8 ? 'max-w-5xl' : 'max-w-6xl';
  return (
    <Modal open={open} onClose={onClose} title={title} width={width}>
      {!issues.length ? (
        <p className="text-sm text-slate-500">Nothing recorded on this sheet yet. · 此表暫未有任何記錄。</p>
      ) : (
        <>
          <p className="mb-2 text-[11px] text-slate-500">
            Read-only — as last saved. Rows also in this reading are tinted blue
            {markIssueId ? '; the amber column is the one this save would overwrite' : ''}. · 唯讀，為最後儲存的狀態。
            藍色行亦出現在今次讀取結果{markIssueId ? '；橙色欄為今次將覆蓋的 issue' : ''}。
          </p>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-50">
                  <th className={`${cell} w-28 whitespace-nowrap text-left`}>
                    {rows.some((r) => r.refNo) ? 'Reference No.' : 'Drawing No.'}
                  </th>
                  <th className={`${cell} min-w-[14rem] text-left`}>Title</th>
                  {issues.map((i) => (
                    <th
                      key={i.id}
                      className={`${cell} w-20 whitespace-nowrap ${i.id === markIssueId ? 'bg-amber-100' : ''}`}
                    >
                      <span className="block font-bold">{i.no}</span>
                      <span className="block font-normal text-slate-500">{i.date || ''}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const inReading = reading.has(String(r.drawingNo || r.refNo || '').replace(/\s+/g, '').toUpperCase());
                  return (
                    <tr key={r.id} className={inReading ? 'bg-sky-50' : ''}>
                      <td className={`${cell} font-medium`}>{r.drawingNo || r.refNo}</td>
                      <td className={cell}>{r.title}</td>
                      {issues.map((i) => (
                        <td key={i.id} className={`${cell} text-center ${i.id === markIssueId ? 'bg-amber-50' : ''}`}>
                          {r.cells?.[i.id] || ''}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  );
}

/** The 👁 beside a row's page number. */
export function PagePreviewButton({ page, onClick }) {
  if (!page) return null;
  return (
    <button
      onClick={onClick}
      title={`Preview page ${page} · 預覽第 ${page} 頁`}
      aria-label={`Preview page ${page}`}
      className="rounded p-0.5 text-slate-400 transition hover:text-brand"
    >
      <Eye className="h-3.5 w-3.5" />
    </button>
  );
}

/**
 * One page of the drawing set in the browser's PDF viewer, with the AI's
 * reading of it alongside, stepping row by row.
 * @param {Uint8Array} bytes   the whole set, already in memory
 * @param {Array} rows         [{ page, drawingNo, drawingTitle, revision }]
 */
export function PagePreview({ bytes, rows, index, onIndex, onClose }) {
  const setRef = useRef(null); // the set, parsed once per dialog
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const row = index != null ? rows[index] : null;

  useEffect(() => {
    if (!row?.page || !bytes) return undefined;
    let alive = true;
    let made = '';
    setUrl('');
    setError('');
    (async () => {
      try {
        // A fresh parse each dialog: extractPage trims the page it cuts, and
        // the bytes kept for Save must stay untouched (they are re-parsed there).
        if (!setRef.current) setRef.current = await loadDrawingSet(bytes);
        const one = await extractPage(setRef.current, row.page);
        made = URL.createObjectURL(new Blob([one], { type: 'application/pdf' }));
        if (alive) setUrl(made);
      } catch (e) {
        if (alive) setError(e.message || 'Could not show this page');
      }
    })();
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [bytes, row?.page]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!row) return null;
  const step = (d) => {
    let i = index + d;
    while (i >= 0 && i < rows.length && !rows[i]?.page) i += d;
    if (i >= 0 && i < rows.length) onIndex(i);
  };

  return (
    <Modal
      open
      onClose={onClose}
      width="max-w-6xl"
      title={`Page ${row.page} · 第 ${row.page} 頁`}
      footer={
        <>
          <Button size="sm" variant="secondary" icon={ChevronLeft} disabled={index <= 0} onClick={() => step(-1)}>
            Previous
          </Button>
          <Button size="sm" variant="secondary" disabled={index >= rows.length - 1} onClick={() => step(1)}>
            Next <ChevronRight className="ml-1 inline h-4 w-4" />
          </Button>
          <Button size="sm" onClick={onClose}>
            Back to the reading
          </Button>
        </>
      }
    >
      <div className="mb-2 rounded-lg bg-sky-50 px-3 py-2 text-xs text-slate-700">
        <span className="font-semibold">AI read:</span> {row.drawingNo || '—'} · {row.drawingTitle || '—'} · Rev{' '}
        {row.revision || '-'}
        <span className="block text-[11px] text-slate-500">
          Check the title block on the drawing below, then correct the row if it differs. · 請對照下圖標題欄，如有出入請返回修正。
        </span>
      </div>
      {error ? (
        <p className="text-sm text-status-red">{error}</p>
      ) : url ? (
        <iframe title={`Page ${row.page}`} src={`${url}#view=FitH`} className="h-[70vh] w-full rounded-lg border border-slate-200" />
      ) : (
        <p className="inline-flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-brand" /> Preparing the page…
        </p>
      )}
    </Modal>
  );
}

/**
 * Opening a register dialog no longer starts the AI (SCL, 2026-12-23): the
 * user reads what will happen here, then presses Start. This panel replaces
 * the confirm dialog that used to stand in front of the register dialogs.
 * @param {string[]} lines  paragraphs, English then Chinese
 */
export function StartReading({ lines, onStart, label = 'Start AI reading · 開始 AI 讀取' }) {
  return (
    <div className="mb-4 rounded-xl border border-brand/40 bg-brand-light/40 p-4">
      <p className="mb-2 inline-flex items-center gap-1.5 text-sm font-semibold text-slate-800">
        <Sparkles className="h-4 w-4 text-brand" /> The AI has not read anything yet · AI 尚未開始讀取
      </p>
      <div className="space-y-2 text-xs leading-relaxed text-slate-600">
        {lines.filter(Boolean).map((l) => (
          <p key={l} className="whitespace-pre-line">
            {l}
          </p>
        ))}
      </div>
      <div className="mt-3">
        <Button icon={Play} onClick={onStart}>
          {label}
        </Button>
      </div>
    </div>
  );
}
