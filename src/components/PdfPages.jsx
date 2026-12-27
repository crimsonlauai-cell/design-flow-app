import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

// ---------------------------------------------------------------------------
// The pages of a large PDF, drawn by us instead of the browser's own viewer.
//
// Measured on a nine-sheet scanned approval set (30 MB): the browser's viewer
// showed blank pages for about 30 seconds after the file was in; this draws a
// sheet in one to two. A sheet is drawn when it comes near the window and
// dropped when it leaves, so a 600-page report does not fill the memory.
// ---------------------------------------------------------------------------

const GAP = 12;
const MAX_PIXELS = 32e6; // a canvas much larger than this fails silently in some browsers

function Sheet({ pdf, number, width, guess, root }) {
  const box = useRef(null);
  const [near, setNear] = useState(false);
  const [ratio, setRatio] = useState(guess); // height / width
  const [drawn, setDrawn] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => setNear(e.isIntersecting), {
      root: root.current,
      rootMargin: '600px 0px',
    });
    seen.observe(box.current);
    return () => seen.disconnect();
  }, [root]);

  useEffect(() => {
    if (!near) return undefined;
    const holder = box.current.querySelector('[data-canvas]');
    let task;
    let stopped = false;
    (async () => {
      try {
        const page = await pdf.getPage(number);
        if (stopped) return;
        const base = page.getViewport({ scale: 1 });
        setRatio(base.height / base.width);
        let scale = (width / base.width) * (window.devicePixelRatio || 1);
        scale = Math.min(scale, Math.sqrt(MAX_PIXELS / (base.width * base.height)));
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.className = 'block h-full w-full';
        task = page.render({ canvasContext: canvas.getContext('2d'), viewport });
        await task.promise;
        if (stopped) return;
        // Swapped in only when finished, so zooming keeps the old picture until then.
        holder.replaceChildren(canvas);
        setDrawn(true);
        setFailed(false);
      } catch {
        if (!stopped) setFailed(true);
      }
    })();
    return () => {
      stopped = true;
      task?.cancel();
    };
  }, [near, pdf, number, width]);

  useEffect(() => {
    if (near) return;
    box.current.querySelector('[data-canvas]').replaceChildren();
    setDrawn(false);
  }, [near]);

  return (
    <div ref={box} data-page={number} className="relative mx-auto bg-white shadow" style={{ width, height: width * ratio }}>
      <div data-canvas className="h-full w-full" />
      {!drawn && (
        <p className="absolute inset-0 flex items-center justify-center text-sm text-slate-500">
          {failed
            ? `Page ${number} could not be drawn · 第 ${number} 頁未能顯示`
            : `Drawing page ${number}… · 正在繪製第 ${number} 頁…`}
        </p>
      )}
    </div>
  );
}

/**
 * @param {{blob:Blob, zoom:number, onPage:(n:number,total:number)=>void, onFail:()=>void}} props
 *   zoom 1 = the sheet fills the width.
 */
export default function PdfPages({ blob, zoom, onPage, onFail }) {
  const scroller = useRef(null);
  const [doc, setDoc] = useState(null); // { pdf, count, ratio }
  const [room, setRoom] = useState(0);

  useEffect(() => {
    let task;
    let stopped = false;
    (async () => {
      try {
        const data = await blob.arrayBuffer();
        if (stopped) return;
        task = pdfjs.getDocument({ data, isEvalSupported: false });
        const pdf = await task.promise;
        const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
        if (stopped) return;
        setDoc({ pdf, count: pdf.numPages, ratio: first.height / first.width });
        onPage(1, pdf.numPages);
      } catch {
        if (!stopped) onFail();
      }
    })();
    return () => {
      stopped = true;
      task?.destroy();
    };
  }, [blob, onPage, onFail]);

  useLayoutEffect(() => {
    const el = scroller.current;
    const measure = () => setRoom(el.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const width = Math.max(200, Math.floor((room - GAP * 2) * zoom));

  // Zooming keeps the same spot of the drawing in the middle of the window.
  const before = useRef(width);
  useLayoutEffect(() => {
    const el = scroller.current;
    const k = width / before.current;
    before.current = width;
    if (k === 1) return;
    el.scrollTop = (el.scrollTop + el.clientHeight / 2) * k - el.clientHeight / 2;
    el.scrollLeft = (el.scrollLeft + el.clientWidth / 2) * k - el.clientWidth / 2;
  }, [width]);

  const onScroll = useCallback(() => {
    if (!doc) return;
    const el = scroller.current;
    const middle = el.getBoundingClientRect().top + el.clientHeight / 2;
    const sheets = [...el.querySelectorAll('[data-page]')];
    const at = sheets.find((s) => s.getBoundingClientRect().bottom + GAP >= middle) || sheets[sheets.length - 1];
    if (at) onPage(Number(at.dataset.page), doc.count);
  }, [doc, onPage]);

  return (
    <div
      ref={scroller}
      onScroll={onScroll}
      tabIndex={0}
      aria-label="Pages"
      className="min-h-0 flex-1 overflow-auto bg-slate-300 outline-none [scrollbar-gutter:stable]"
    >
      <div className="flex min-w-max flex-col" style={{ gap: GAP, padding: GAP }}>
        {doc && room > 0
          ? Array.from({ length: doc.count }, (_, i) => (
              <Sheet key={i} pdf={doc.pdf} number={i + 1} width={width} guess={doc.ratio} root={scroller} />
            ))
          : <p className="p-6 text-sm text-slate-600">Preparing pages… · 正在準備頁面…</p>}
      </div>
    </div>
  );
}
