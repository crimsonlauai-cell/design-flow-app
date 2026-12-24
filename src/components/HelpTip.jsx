import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle, X, AlertTriangle } from 'lucide-react';
import clsx from 'clsx';
import { HELP } from '../content/helpTopics';

// ---------------------------------------------------------------------------
// The (?) that sits beside a control and explains it.
//
// Opens on CLICK, not hover: hover panels get in the way of the pointer on the
// way to the control, and vanish the moment you try to read them. Everything is
// keyboard reachable and Escape closes.
//
// Rendered through a portal and positioned in viewport coordinates, so a panel
// beside a control near the bottom of a scrolled modal is not clipped by the
// modal's own overflow.
// ---------------------------------------------------------------------------

const PANEL_WIDTH = 340;
const GAP = 8;

/** Renders **bold** runs. The topics need emphasis; they do not need Markdown. */
function Rich({ text }) {
  const parts = String(text).split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) =>
    p.startsWith('**') && p.endsWith('**') ? (
      <strong key={i} className="font-semibold text-slate-800">{p.slice(2, -2)}</strong>
    ) : (
      <span key={i}>{p}</span>
    )
  );
}

/**
 * One bilingual passage: English, then 繁體中文 under it.
 *
 * English leads because the UI labels it explains are English. The Chinese is
 * set slightly tighter and quieter so the pair reads as one passage rather than
 * two competing ones — but it is the same size, because for some readers it is
 * the line that actually gets read.
 */
function Bi({ pair, className, zhClassName }) {
  if (!pair) return null;
  const [en, zh] = Array.isArray(pair) ? pair : [pair, null];
  return (
    <div className={className}>
      <span lang="en"><Rich text={en} /></span>
      {zh && (
        <span lang="zh-Hant" className={clsx('mt-0.5 block text-slate-500', zhClassName)}>
          <Rich text={zh} />
        </span>
      )}
    </div>
  );
}

function Panel({ topic, anchor, onClose }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);

  useLayoutEffect(() => {
    const a = anchor.getBoundingClientRect();
    // Bilingual topics run to roughly twice the height of the old single-language
    // ones, so the tallest can exceed the viewport. The panel caps itself and
    // scrolls; measure the CAPPED height when deciding whether to flip up.
    const h = Math.min(ref.current?.offsetHeight || 220, window.innerHeight * 0.7);
    // Prefer below-right of the (?), then flip up or left to stay on screen.
    let top = a.bottom + GAP;
    if (top + h > window.innerHeight - GAP) top = Math.max(GAP, a.top - h - GAP);
    let left = a.left - 12;
    if (left + PANEL_WIDTH > window.innerWidth - GAP) {
      left = Math.max(GAP, window.innerWidth - PANEL_WIDTH - GAP);
    }
    setPos({ top, left });
  }, [anchor]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    const onDown = (e) => {
      if (!ref.current?.contains(e.target) && !anchor.contains(e.target)) onClose();
    };
    // A panel pinned to a moving anchor is worse than no panel — but a long
    // bilingual topic scrolls INSIDE the panel, and closing on that would make
    // the lower half unreadable.
    const onScroll = (e) => {
      if (!ref.current?.contains(e.target)) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onClose);
    };
  }, [anchor, onClose]);

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={topic.title[0]}
      style={{ width: PANEL_WIDTH, top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
      className={clsx(
        'no-print fixed z-[70] max-h-[70vh] overflow-y-auto overscroll-contain rounded-xl',
        'border border-white/70 bg-white/95 p-4 shadow-xl backdrop-blur',
        'text-xs leading-relaxed text-slate-600',
        !pos && 'invisible'
      )}
    >
      <div className="mb-2 flex items-start justify-between gap-3">
        <div className="text-sm font-bold text-slate-800">
          <h4 lang="en">{topic.title[0]}</h4>
          <p lang="zh-Hant" className="mt-0.5 text-xs font-semibold text-slate-500">{topic.title[1]}</p>
        </div>
        <button
          onClick={onClose}
          className="-mr-1 -mt-1 shrink-0 rounded p-1 text-slate-400 transition hover:text-slate-700"
          aria-label="Close help"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <Bi pair={topic.what} className="mb-2.5 font-medium text-slate-700" />

      {topic.points?.length > 0 && (
        <dl className="mb-2.5 space-y-2 rounded-lg bg-slate-50/80 p-2.5">
          {topic.points.map(([term, en, zh]) => (
            <div key={term}>
              <dt lang="en" className="font-semibold text-slate-700">{term}</dt>
              <Bi pair={[en, zh]} className="text-slate-600" />
            </div>
          ))}
        </dl>
      )}

      {topic.body?.map((pair, i) => (
        <Bi key={i} pair={pair} className="mb-2.5 last:mb-0" />
      ))}

      {topic.warn && (
        <div className="mt-2.5 flex gap-1.5 rounded-lg bg-amber-50 p-2.5 text-amber-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <Bi pair={topic.warn} zhClassName="text-amber-700/80" />
        </div>
      )}
    </div>,
    document.body
  );
}

/**
 * @param {string} topic  key into HELP (src/content/helpTopics.js)
 */
export default function HelpTip({ topic, className }) {
  const entry = HELP[topic];
  const btn = useRef(null);
  const [open, setOpen] = useState(false);

  // A (?) that explains nothing is worse than none at all.
  if (!entry) return null;

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Help: ${entry.title[0]} ${entry.title[1]}`}
        aria-expanded={open}
        className={clsx(
          // Drawn at 16px, clickable at 24px.
          'no-print relative inline-flex h-4 w-4 shrink-0 before:absolute before:-inset-1 before:content-[""] items-center justify-center rounded-full align-middle',
          'text-slate-500 transition hover:text-brand focus-visible:text-brand',
          open && 'text-brand',
          className
        )}
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>
      {open && <Panel topic={entry} anchor={btn.current} onClose={() => setOpen(false)} />}
    </>
  );
}
