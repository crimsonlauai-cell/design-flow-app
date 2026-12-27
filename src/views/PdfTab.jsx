import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, FileText, Printer, RotateCw, TriangleAlert, ZoomIn, ZoomOut } from 'lucide-react';
import { getStorage } from '../services/storage';

// Carries pdf.js, which most pages never need.
const PdfPages = lazy(() => import('../components/PdfPages'));

// ---------------------------------------------------------------------------
// One stored PDF in its own tab.
//
// The browser's viewer draws nothing until the whole file is in, so a large
// scanned set used to sit as blank white pages. Here the download is shown
// as it happens.
//
// A small file then goes to the browser's own viewer. A large one is drawn by
// PdfPages, because the browser's viewer leaves big scans blank for another
// half minute; it stays one click away, for printing and searching.
// ---------------------------------------------------------------------------

const barButton =
  'inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 font-medium text-brand transition hover:bg-brand-light disabled:opacity-40';

const BIG = 10 * 1024 * 1024;
const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3, 4, 6];
const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;

export default function PdfTab() {
  const [params] = useSearchParams();
  const ref = params.get('file') || '';
  const name = params.get('name') || 'PDF';
  const [progress, setProgress] = useState({ loaded: 0, total: 0 });
  const [file, setFile] = useState(null); // { url, blob }
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [native, setNative] = useState(false); // the browser's own viewer
  const [zoom, setZoom] = useState(1);
  const [at, setAt] = useState(null); // { page, count }
  const onPage = useCallback((page, count) => setAt({ page, count }), []);
  const onFail = useCallback(() => setNative(true), []);

  useEffect(() => {
    document.title = name;
  }, [name]);

  useEffect(() => {
    // The address bar can say anything; only our own stored files are opened.
    if (!ref.startsWith('/designapi/files?')) {
      setError('This link does not point to a stored file.');
      return undefined;
    }
    const stop = new AbortController();
    let url;
    setError('');
    setFile(null);
    setProgress({ loaded: 0, total: 0 });
    getStorage()
      .fetchPdfBlob(ref, { signal: stop.signal, onProgress: (p) => !stop.signal.aborted && setProgress(p) })
      .then((blob) => {
        if (stop.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setFile({ url, blob });
      })
      .catch((e) => !stop.signal.aborted && setError(e.message));
    return () => {
      stop.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [ref, attempt]);

  if (file) {
    const drawn = file.blob.size > BIG && !native;
    const step = (d) => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(z) + d))]);
    return (
      <div className="flex h-dvh flex-col bg-slate-800">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-white px-3 py-1.5 text-xs text-slate-600">
          <span className="min-w-0 flex-1 basis-48 truncate font-semibold text-slate-800" title={name}>{name}</span>
          {drawn && (
            <>
              {at && <span className="tabular-nums">Page {at.page} / {at.count}</span>}
              <span className="inline-flex items-center">
                <button onClick={() => step(-1)} disabled={zoom === ZOOMS[0]} aria-label="Zoom out" title="Zoom out · 縮小" className={barButton}>
                  <ZoomOut className="h-4 w-4" />
                </button>
                <button onClick={() => setZoom(1)} title="Fit to width · 符合闊度" className={`${barButton} min-w-14 justify-center tabular-nums`}>
                  {Math.round(zoom * 100)}%
                </button>
                <button onClick={() => step(1)} disabled={zoom === ZOOMS[ZOOMS.length - 1]} aria-label="Zoom in" title="Zoom in · 放大" className={barButton}>
                  <ZoomIn className="h-4 w-4" />
                </button>
              </span>
              <button
                onClick={() => setNative(true)}
                title="Use the browser's viewer to print or search. A large file can stay blank for half a minute there. · 用瀏覽器檢視器列印或搜尋；大檔案可能要空白半分鐘"
                className={barButton}
              >
                <Printer className="h-4 w-4" />
                Print / search · 列印／搜尋
              </button>
            </>
          )}
          {/* The browser viewer's own save button would name the file after its temporary address. */}
          <a href={file.url} download={name} className={barButton}>
            <Download className="h-4 w-4" />
            Download · 下載
          </a>
        </div>
        {drawn ? (
          <Suspense fallback={<div className="flex-1 bg-slate-300" />}>
            <PdfPages blob={file.blob} zoom={zoom} onPage={onPage} onFail={onFail} />
          </Suspense>
        ) : (
          <>
            {file.blob.size > BIG && (
              <p className="flex flex-wrap items-center gap-x-3 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Large file ({mb(file.blob.size)}): pages can stay blank for half a minute here. · 檔案較大，頁面可能要空白半分鐘才顯示。
                <button onClick={() => setNative(false)} className="font-semibold underline">Back · 返回</button>
              </p>
            )}
            <iframe title={name} src={file.url} className="min-h-0 w-full flex-1 border-0" />
          </>
        )}
      </div>
    );
  }

  const { loaded, total } = progress;
  const pct = total ? Math.min(100, Math.round((loaded / total) * 100)) : null;

  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <div className="glass-strong w-full max-w-md rounded-2xl p-6">
        <div className="flex items-start gap-3">
          {error ? (
            <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-status-red" />
          ) : (
            <FileText className="mt-0.5 h-5 w-5 shrink-0 text-brand" />
          )}
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-slate-800">
              {error ? 'Could not open this file · 未能開啟檔案' : 'Opening file · 正在開啟檔案'}
            </h1>
            <p className="mt-0.5 break-all text-xs text-slate-600">{name}</p>
          </div>
        </div>
        {error ? (
          <>
            <p role="alert" className="mt-4 text-sm text-slate-700">{error}</p>
            <button
              onClick={() => setAttempt((n) => n + 1)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-sm font-medium text-white"
            >
              <RotateCw className="h-4 w-4" />
              Try again · 再試
            </button>
          </>
        ) : (
          <>
            <div
              role="progressbar"
              aria-label="Download progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct ?? undefined}
              className="mt-5 h-2 overflow-hidden rounded-full bg-slate-200"
            >
              <div className="h-full rounded-full bg-brand transition-[width] duration-200" style={{ width: `${pct ?? 0}%` }} />
            </div>
            <p className="mt-2 flex justify-between text-xs tabular-nums text-slate-600">
              <span>{total ? `${mb(loaded)} / ${mb(total)}` : loaded ? mb(loaded) : 'Connecting · 連接中'}</span>
              {pct != null && <span className="font-semibold text-slate-700">{pct}%</span>}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
